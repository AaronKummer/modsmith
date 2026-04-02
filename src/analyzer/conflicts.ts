import {
  ParsedMod,
  Conflict,
  FieldConflict,
  ConflictSeverity,
  StatEntry,
  TreasureTable,
  OsirisGoal,
} from "../types.js";

export interface AnalysisReport {
  totalMods: number;
  totalConflicts: number;
  conflicts: Conflict[];
  summary: { info: number; mergeable: number; conflict: number };
}

/**
 * Analyze multiple parsed mods for conflicts.
 */
export function analyzeConflicts(mods: ParsedMod[]): AnalysisReport {
  const conflicts: Conflict[] = [];

  conflicts.push(...analyzeStatConflicts(mods));
  conflicts.push(...analyzeTreasureConflicts(mods));
  conflicts.push(...analyzeOsirisConflicts(mods));

  const summary = { info: 0, mergeable: 0, conflict: 0 };
  for (const c of conflicts) {
    summary[c.severity]++;
  }

  return {
    totalMods: mods.length,
    totalConflicts: conflicts.length,
    conflicts,
    summary,
  };
}

/**
 * Detect stat entry conflicts across mods.
 *
 * Two mods touching the same stat entry name is a potential conflict.
 * If they modify different fields, it's mergeable.
 * If they modify the same field to different values, it's a true conflict.
 * If they modify the same field to the same value, it's just info.
 */
function analyzeStatConflicts(mods: ParsedMod[]): Conflict[] {
  const conflicts: Conflict[] = [];

  // Group entries by name across all mods
  const entryMap = new Map<string, { mod: string; entry: StatEntry }[]>();

  for (const mod of mods) {
    for (const [key, entry] of mod.stats) {
      if (!entryMap.has(key)) entryMap.set(key, []);
      entryMap.get(key)!.push({ mod: mod.info.name, entry });
    }
  }

  for (const [key, sources] of entryMap) {
    if (sources.length < 2) continue;

    const sepIdx = key.indexOf("::");
    const entryType = key.slice(0, sepIdx);
    const entryName = key.slice(sepIdx + 2);
    const fieldConflicts: FieldConflict[] = [];

    // Collect all fields across all sources
    const allFields = new Set<string>();
    for (const s of sources) {
      for (const f of s.entry.fields.keys()) {
        allFields.add(f);
      }
    }

    let hasTrue = false;
    let hasMergeable = false;

    for (const field of allFields) {
      const values: { mod: string; value: string }[] = [];
      for (const s of sources) {
        const val = s.entry.fields.get(field);
        if (val !== undefined) {
          values.push({ mod: s.mod, value: val });
        }
      }

      if (values.length < 2) {
        // Only one mod touches this field -- mergeable
        hasMergeable = true;
        continue;
      }

      // Multiple mods touch this field
      const uniqueValues = new Set(values.map((v) => v.value));
      if (uniqueValues.size > 1) {
        hasTrue = true;
        fieldConflicts.push({ field, values });
      }
      // Same value = no real conflict, just duplication
    }

    if (fieldConflicts.length === 0 && !hasMergeable) continue;

    let severity: ConflictSeverity;
    let suggestion: string;

    if (hasTrue) {
      severity = "conflict";
      suggestion = `Mods set different values for the same fields. A compatibility patch is needed to choose or merge values.`;
    } else if (hasMergeable) {
      severity = "mergeable";
      suggestion = `Mods modify different fields on the same entry. These can be auto-merged into a compatibility patch.`;
    } else {
      severity = "info";
      suggestion = `Mods set identical values. No action needed -- last in load order wins with same result.`;
    }

    conflicts.push({
      severity,
      category: "stat",
      entryName,
      entryType,
      mods: sources.map((s) => s.mod),
      details: fieldConflicts,
      suggestion,
    });
  }

  return conflicts;
}

/**
 * Detect treasure table conflicts.
 * Two mods defining the same treasure table name is a conflict
 * since the last one loaded fully replaces the first.
 */
function analyzeTreasureConflicts(mods: ParsedMod[]): Conflict[] {
  const conflicts: Conflict[] = [];

  const tableMap = new Map<string, { mod: string; table: TreasureTable }[]>();

  for (const mod of mods) {
    for (const [name, table] of mod.treasureTables) {
      if (!tableMap.has(name)) tableMap.set(name, []);
      tableMap.get(name)!.push({ mod: mod.info.name, table });
    }
  }

  for (const [name, sources] of tableMap) {
    if (sources.length < 2) continue;

    // Compare subtable counts and entries
    const first = sources[0].table;
    let allIdentical = true;

    for (let i = 1; i < sources.length; i++) {
      const other = sources[i].table;
      if (first.subtables.length !== other.subtables.length) {
        allIdentical = false;
        break;
      }
      for (let j = 0; j < first.subtables.length; j++) {
        const a = first.subtables[j].entries.join("\n");
        const b = other.subtables[j]?.entries.join("\n") ?? "";
        if (a !== b) {
          allIdentical = false;
          break;
        }
      }
    }

    conflicts.push({
      severity: allIdentical ? "info" : "conflict",
      category: "treasure",
      entryName: name,
      entryType: "TreasureTable",
      mods: sources.map((s) => s.mod),
      details: [],
      suggestion: allIdentical
        ? "Identical treasure table definitions. No action needed."
        : "Multiple mods redefine this treasure table. Only the last in load order takes effect. A merge patch can combine entries from all mods.",
    });
  }

  return conflicts;
}

/**
 * Detect Osiris scripting conflicts.
 *
 * Checks for:
 * - Same-named procedures (PROC) across mods
 * - Same-named queries (QRY) across mods
 * - Same DB_ fact names being written by multiple mods (potential logic collision)
 */
function analyzeOsirisConflicts(mods: ParsedMod[]): Conflict[] {
  const conflicts: Conflict[] = [];

  // Check PROC name collisions
  const procMap = new Map<string, { mod: string; goalName: string }[]>();
  const qryMap = new Map<string, { mod: string; goalName: string }[]>();
  const dbMap = new Map<string, { mod: string; goalName: string }[]>();

  for (const mod of mods) {
    for (const [, goal] of mod.osirisGoals) {
      for (const proc of goal.procedures) {
        if (!procMap.has(proc.name)) procMap.set(proc.name, []);
        procMap.get(proc.name)!.push({ mod: mod.info.name, goalName: goal.name });
      }
      for (const qry of goal.queries) {
        if (!qryMap.has(qry.name)) qryMap.set(qry.name, []);
        qryMap.get(qry.name)!.push({ mod: mod.info.name, goalName: goal.name });
      }
      for (const db of goal.databases) {
        if (!dbMap.has(db)) dbMap.set(db, []);
        const existing = dbMap.get(db)!;
        if (!existing.some((e) => e.mod === mod.info.name)) {
          existing.push({ mod: mod.info.name, goalName: goal.name });
        }
      }
    }
  }

  for (const [name, sources] of procMap) {
    if (sources.length < 2) continue;
    const mods = [...new Set(sources.map((s) => s.mod))];
    if (mods.length < 2) continue;

    conflicts.push({
      severity: "conflict",
      category: "osiris",
      entryName: name,
      entryType: "Procedure",
      mods,
      details: [],
      suggestion: `Multiple mods define PROC ${name}. The behavior depends on goal load order and may cause unexpected results.`,
    });
  }

  for (const [name, sources] of qryMap) {
    if (sources.length < 2) continue;
    const mods = [...new Set(sources.map((s) => s.mod))];
    if (mods.length < 2) continue;

    conflicts.push({
      severity: "conflict",
      category: "osiris",
      entryName: name,
      entryType: "Query",
      mods,
      details: [],
      suggestion: `Multiple mods define QRY ${name}. Queries with the same name combine via OR logic, which may or may not be intentional.`,
    });
  }

  for (const [name, sources] of dbMap) {
    if (sources.length < 2) continue;
    const mods = [...new Set(sources.map((s) => s.mod))];
    if (mods.length < 2) continue;

    // DB_ collisions are often intentional (reading a shared DB) but worth flagging
    conflicts.push({
      severity: "info",
      category: "osiris",
      entryName: name,
      entryType: "Database",
      mods,
      details: [],
      suggestion: `Multiple mods read/write ${name}. This is normal for well-known databases (DB_IsPlayer, etc.) but may indicate a naming collision for mod-specific data.`,
    });
  }

  return conflicts;
}
