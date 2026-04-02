import { readdir, readFile, stat } from "node:fs/promises";
import { join, basename, extname } from "node:path";
import { ParsedMod, ModInfo, StatEntry, OsirisGoal, TreasureTable } from "./types.js";
import { parseStatFile, statFileCategory } from "./parsers/stats.js";
import { parseOsirisGoal } from "./parsers/osiris.js";
import { parseTreasureFile } from "./parsers/treasure.js";

const STAT_FILE_NAMES = new Set([
  "weapon.txt", "armor.txt", "character.txt", "potion.txt", "object.txt",
  "skill_target.txt", "skill_projectile.txt", "skill_shout.txt",
  "skill_summon.txt", "skill_cone.txt", "skill_zone.txt",
  "skill_tornado.txt", "skill_rush.txt", "skill_quake.txt",
  "skill_rain.txt", "skill_wall.txt", "skill_storm.txt",
  "skill_jump.txt", "skill_multistrike.txt", "skill_path.txt",
  "status_consume.txt", "status_damage.txt", "status_heal.txt",
  "status_hit.txt", "status_polymorphed.txt",
  "deltamodifier.txt", "data.txt",
]);

/**
 * Load an unpacked mod directory and parse all its content.
 */
export async function loadUnpackedMod(modDir: string): Promise<ParsedMod> {
  const info = await detectModInfo(modDir);
  const stats = new Map<string, StatEntry>();
  const osirisGoals = new Map<string, OsirisGoal>();
  const treasureTables = new Map<string, TreasureTable>();

  // Scan for stat files in Public/*/Stats/Generated/Data/
  const statFiles = await findFiles(modDir, (rel) => {
    const lower = rel.toLowerCase().replace(/\\/g, "/");
    return lower.includes("/stats/generated/data/") && lower.endsWith(".txt");
  });

  for (const file of statFiles) {
    const content = await readFile(file, "utf-8");
    const entries = parseStatFile(content, file, info.name);
    for (const entry of entries) {
      stats.set(`${entry.type}::${entry.name}`, entry);
    }
  }

  // Scan for treasure tables in Public/*/Stats/Generated/TreasureTable.txt
  const ttFiles = await findFiles(modDir, (rel) => {
    const lower = rel.toLowerCase().replace(/\\/g, "/");
    return lower.includes("/stats/generated/") && lower.endsWith("treasuretable.txt");
  });

  for (const file of ttFiles) {
    const content = await readFile(file, "utf-8");
    const tables = parseTreasureFile(content, file, info.name);
    for (const table of tables) {
      treasureTables.set(table.name, table);
    }
  }

  // Scan for Osiris goal files in Mods/*/Story/RawFiles/Goals/
  const goalFiles = await findFiles(modDir, (rel) => {
    const lower = rel.toLowerCase().replace(/\\/g, "/");
    return lower.includes("/story/rawfiles/goals/") && lower.endsWith(".txt");
  });

  for (const file of goalFiles) {
    const content = await readFile(file, "utf-8");
    const goal = parseOsirisGoal(content, file, info.name);
    osirisGoals.set(goal.name, goal);
  }

  return { info, stats, osirisGoals, treasureTables };
}

/**
 * Try to detect mod info from meta.lsx or directory structure.
 */
async function detectModInfo(modDir: string): Promise<ModInfo> {
  const dirName = basename(modDir);

  // Try to find meta.lsx
  const metaFiles = await findFiles(modDir, (rel) => {
    return rel.toLowerCase().endsWith("meta.lsx");
  });

  if (metaFiles.length > 0) {
    try {
      const content = await readFile(metaFiles[0], "utf-8");
      return parseMetaLsx(content, modDir);
    } catch {
      // Fall through to default
    }
  }

  return {
    name: dirName,
    uuid: "",
    folder: dirName,
    sourceDir: modDir,
  };
}

/**
 * Minimal meta.lsx parser - extracts mod name, UUID, author, description.
 * Only looks inside the ModuleInfo node, not Dependencies.
 */
function parseMetaLsx(content: string, modDir: string): ModInfo {
  // Extract just the ModuleInfo section to avoid matching dependency attributes
  const moduleInfoMatch = content.match(
    /id="ModuleInfo"[\s\S]*?<\/node>/i
  );
  const section = moduleInfoMatch ? moduleInfoMatch[0] : content;

  const attr = (id: string): string => {
    const match = section.match(new RegExp(`id="${id}"[^/]*?value="([^"]*)"`, "i"));
    return match ? match[1] : "";
  };

  // Decode XML entities in name/description
  const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"');

  const name = attr("Name") || basename(modDir);
  const description = attr("Description");

  return {
    name: decode(name),
    uuid: attr("UUID"),
    folder: attr("Folder") || basename(modDir),
    author: attr("Author") || undefined,
    description: description ? decode(description) : undefined,
    sourceDir: modDir,
  };
}

/**
 * Recursively find files matching a predicate.
 */
async function findFiles(
  dir: string,
  predicate: (relativePath: string) => boolean,
  base?: string
): Promise<string[]> {
  base = base ?? dir;
  const results: string[] = [];

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const full = join(dir, entry.name);
    const rel = full.slice(base.length);

    if (entry.isDirectory()) {
      results.push(...(await findFiles(full, predicate, base)));
    } else if (entry.isFile() && predicate(rel)) {
      results.push(full);
    }
  }

  return results;
}
