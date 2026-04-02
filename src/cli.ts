#!/usr/bin/env node

import { argv, exit, stdout } from "node:process";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { loadUnpackedMod } from "./loader.js";
import { analyzeConflicts, AnalysisReport } from "./analyzer/conflicts.js";
import type { Conflict, ParsedMod } from "./types.js";

const HELP = `
modsmith - DOS2/BG3 mod conflict analyzer

Usage:
  modsmith analyze <dir> [<dir2> ...]   Analyze unpacked mod directories for conflicts
  modsmith scan <modsDir>               Scan a directory containing multiple unpacked mods
  modsmith info <dir>                   Show parsed info for a single mod
  modsmith help                         Show this help

Examples:
  modsmith analyze ./OdinPyro_Unpacked ./Conflux_Unpacked
  modsmith scan ./AllMyUnpackedMods/
  modsmith info ./OdinPyro_Unpacked
`;

async function main() {
  const args = argv.slice(2);
  const command = args[0];

  if (!command || command === "help" || command === "--help") {
    console.log(HELP);
    return;
  }

  if (command === "analyze") {
    const dirs = args.slice(1);
    if (dirs.length === 0) {
      console.error("Error: provide at least one unpacked mod directory");
      exit(1);
    }
    const mods = await loadMods(dirs);
    const report = analyzeConflicts(mods);
    printReport(report);
    return;
  }

  if (command === "scan") {
    const scanDir = args[1];
    if (!scanDir) {
      console.error("Error: provide a directory to scan");
      exit(1);
    }
    const dirs = await getSubdirectories(scanDir);
    if (dirs.length === 0) {
      console.error("No subdirectories found in " + scanDir);
      exit(1);
    }
    console.log(`Found ${dirs.length} directories to scan...\n`);
    const mods = await loadMods(dirs);
    const report = analyzeConflicts(mods);
    printReport(report);
    return;
  }

  if (command === "info") {
    const dir = args[1];
    if (!dir) {
      console.error("Error: provide an unpacked mod directory");
      exit(1);
    }
    const mod = await loadUnpackedMod(dir);
    printModInfo(mod);
    return;
  }

  console.error(`Unknown command: ${command}`);
  console.log(HELP);
  exit(1);
}

async function loadMods(dirs: string[]): Promise<ParsedMod[]> {
  const mods: ParsedMod[] = [];
  for (const dir of dirs) {
    process.stdout.write(`Loading ${dir}...`);
    try {
      const mod = await loadUnpackedMod(dir);
      const statCount = mod.stats.size;
      const goalCount = mod.osirisGoals.size;
      const ttCount = mod.treasureTables.size;
      console.log(` ${mod.info.name} (${statCount} stats, ${goalCount} goals, ${ttCount} treasure tables)`);
      mods.push(mod);
    } catch (e: any) {
      console.log(` FAILED: ${e.message}`);
    }
  }
  console.log();
  return mods;
}

function printModInfo(mod: ParsedMod) {
  console.log(`Mod: ${mod.info.name}`);
  if (mod.info.uuid) console.log(`UUID: ${mod.info.uuid}`);
  if (mod.info.author) console.log(`Author: ${mod.info.author}`);
  if (mod.info.description) console.log(`Description: ${mod.info.description}`);
  console.log(`Source: ${mod.info.sourceDir}`);
  console.log();

  console.log(`Stats: ${mod.stats.size} entries`);
  if (mod.stats.size > 0) {
    const byType = new Map<string, number>();
    for (const [, entry] of mod.stats) {
      byType.set(entry.type, (byType.get(entry.type) ?? 0) + 1);
    }
    for (const [type, count] of [...byType].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${type}: ${count}`);
    }
  }

  console.log(`\nOsiris Goals: ${mod.osirisGoals.size}`);
  if (mod.osirisGoals.size > 0) {
    let totalRules = 0, totalProcs = 0, totalDbs = 0;
    for (const [, goal] of mod.osirisGoals) {
      totalRules += goal.rules.length;
      totalProcs += goal.procedures.length;
      totalDbs += goal.databases.length;
    }
    console.log(`  Rules: ${totalRules}`);
    console.log(`  Procedures: ${totalProcs}`);
    console.log(`  Databases referenced: ${totalDbs}`);
  }

  console.log(`\nTreasure Tables: ${mod.treasureTables.size}`);
  if (mod.treasureTables.size > 0) {
    for (const [name] of [...mod.treasureTables].slice(0, 10)) {
      console.log(`  ${name}`);
    }
    if (mod.treasureTables.size > 10) {
      console.log(`  ... and ${mod.treasureTables.size - 10} more`);
    }
  }
}

function printReport(report: AnalysisReport) {
  console.log("=".repeat(60));
  console.log(`MODSMITH CONFLICT REPORT`);
  console.log(`Mods analyzed: ${report.totalMods}`);
  console.log("=".repeat(60));
  console.log();

  if (report.totalConflicts === 0) {
    console.log("No conflicts detected. All clear!");
    return;
  }

  console.log(`Total issues: ${report.totalConflicts}`);
  console.log(`  Conflicts:  ${report.summary.conflict} (need manual resolution or patch)`);
  console.log(`  Mergeable:  ${report.summary.mergeable} (can be auto-merged)`);
  console.log(`  Info:       ${report.summary.info} (no action needed)`);
  console.log();

  // Print conflicts grouped by severity
  const bySeverity: Record<string, Conflict[]> = {
    conflict: [],
    mergeable: [],
    info: [],
  };
  for (const c of report.conflicts) {
    bySeverity[c.severity].push(c);
  }

  if (bySeverity.conflict.length > 0) {
    console.log("-".repeat(60));
    console.log("CONFLICTS (need resolution)");
    console.log("-".repeat(60));
    for (const c of bySeverity.conflict) {
      printConflict(c);
    }
  }

  if (bySeverity.mergeable.length > 0) {
    console.log("-".repeat(60));
    console.log("MERGEABLE (can auto-merge)");
    console.log("-".repeat(60));
    for (const c of bySeverity.mergeable) {
      printConflict(c);
    }
  }

  if (bySeverity.info.length > 0) {
    console.log("-".repeat(60));
    console.log("INFO (no action needed)");
    console.log("-".repeat(60));
    for (const c of bySeverity.info) {
      printConflict(c);
    }
  }
}

function printConflict(c: Conflict) {
  const icon = c.severity === "conflict" ? "X" : c.severity === "mergeable" ? "~" : ".";
  console.log(`\n  [${icon}] ${c.category}/${c.entryType}: ${c.entryName}`);
  console.log(`      Mods: ${c.mods.join(", ")}`);

  if (c.details.length > 0) {
    for (const d of c.details) {
      console.log(`      Field "${d.field}":`);
      for (const v of d.values) {
        console.log(`        ${v.mod}: "${v.value}"`);
      }
    }
  }

  if (c.suggestion) {
    console.log(`      -> ${c.suggestion}`);
  }
}

async function getSubdirectories(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => join(dir, e.name));
}

main().catch((e) => {
  console.error("Fatal:", e.message);
  exit(1);
});
