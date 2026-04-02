import { OsirisGoal, OsirisRule, OsirisProcedure, OsirisQuery } from "../types.js";

/**
 * Parse an Osiris goal file (.txt).
 *
 * Structure:
 *   Version 1
 *   SubGoalCombiner SGC_AND
 *   INITSECTION
 *   ...
 *   KBSECTION
 *   IF ... THEN ...
 *   PROC ...
 *   QRY ...
 *   EXITSECTION
 *   ENDEXITSECTION
 *   ParentTargetEdge "ParentGoal"
 */
export function parseOsirisGoal(
  content: string,
  sourceFile: string,
  sourceMod: string
): OsirisGoal {
  const lines = content.split(/\r?\n/);
  const goalName = extractGoalName(sourceFile);

  const goal: OsirisGoal = {
    name: goalName,
    initSection: [],
    rules: [],
    procedures: [],
    queries: [],
    databases: [],
    sourceFile,
    sourceMod,
  };

  let section: "none" | "init" | "kb" | "exit" = "none";
  let blockLines: string[] = [];
  let blockType: "rule" | "proc" | "qry" | null = null;

  const flushBlock = () => {
    if (!blockType || blockLines.length === 0) return;
    const raw = blockLines.join("\n").trim();

    if (blockType === "rule") {
      goal.rules.push(parseRule(raw));
    } else if (blockType === "proc") {
      goal.procedures.push(parseProcedure(raw));
    } else if (blockType === "qry") {
      goal.queries.push(parseQuery(raw));
    }

    // Extract DB_ writes from THEN sections
    for (const line of blockLines) {
      const dbMatch = line.match(/\b(DB_\w+)\s*\(/);
      if (dbMatch && !goal.databases.includes(dbMatch[1])) {
        goal.databases.push(dbMatch[1]);
      }
    }

    blockLines = [];
    blockType = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    // Section markers
    if (line === "INITSECTION") { section = "init"; continue; }
    if (line === "KBSECTION") { section = "kb"; flushBlock(); continue; }
    if (line === "EXITSECTION") { section = "exit"; flushBlock(); continue; }
    if (line === "ENDEXITSECTION") { section = "none"; continue; }

    // Parent goal
    const parentMatch = line.match(/^ParentTargetEdge\s+"([^"]+)"/);
    if (parentMatch) {
      goal.parent = parentMatch[1];
      continue;
    }

    if (section === "init") {
      if (line && !line.startsWith("//") && !line.startsWith("Version") && !line.startsWith("SubGoalCombiner")) {
        goal.initSection.push(line);
        const dbMatch = line.match(/\b(DB_\w+)\s*\(/);
        if (dbMatch && !goal.databases.includes(dbMatch[1])) {
          goal.databases.push(dbMatch[1]);
        }
      }
      continue;
    }

    if (section === "kb") {
      // Detect new block starts
      if (/^IF\b/.test(line)) {
        flushBlock();
        blockType = "rule";
        blockLines.push(line);
      } else if (/^PROC\b/.test(line)) {
        flushBlock();
        blockType = "proc";
        blockLines.push(line);
      } else if (/^QRY\b/.test(line)) {
        flushBlock();
        blockType = "qry";
        blockLines.push(line);
      } else if (blockType) {
        blockLines.push(line);
      }
    }
  }

  flushBlock();
  return goal;
}

function extractGoalName(filePath: string): string {
  const parts = filePath.replace(/\\/g, "/").split("/");
  const filename = parts[parts.length - 1];
  return filename.replace(/\.txt$/i, "");
}

function parseRule(raw: string): OsirisRule {
  const lines = raw.split("\n").map((l) => l.trim());
  let trigger = "";
  const conditions: string[] = [];
  const actions: string[] = [];
  let inThen = false;

  for (const line of lines) {
    if (!line || line === "IF" || line === "THEN") {
      if (line === "THEN") inThen = true;
      continue;
    }
    if (line === "AND") continue;

    if (inThen) {
      actions.push(line.replace(/;$/, ""));
    } else if (!trigger) {
      trigger = line.replace(/;$/, "");
    } else {
      conditions.push(line.replace(/;$/, ""));
    }
  }

  return { trigger, conditions, actions, raw };
}

function parseProcedure(raw: string): OsirisProcedure {
  const nameMatch = raw.match(/^PROC\s*\n\s*(\w+)\s*\(/m);
  return {
    name: nameMatch ? nameMatch[1] : "unknown",
    raw,
  };
}

function parseQuery(raw: string): OsirisQuery {
  const nameMatch = raw.match(/^QRY\s*\n\s*(\w+)\s*\(/m);
  return {
    name: nameMatch ? nameMatch[1] : "unknown",
    raw,
  };
}
