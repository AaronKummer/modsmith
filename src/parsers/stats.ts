import { StatEntry } from "../types.js";

/**
 * Parse DOS2 stat files (.txt) - the "new entry" / "data" key-value format.
 *
 * Format:
 *   new entry "EntryName"
 *   type "Weapon"
 *   using "ParentEntry"
 *   data "FieldName" "FieldValue"
 */
export function parseStatFile(
  content: string,
  sourceFile: string,
  sourceMod: string
): StatEntry[] {
  const entries: StatEntry[] = [];
  let current: StatEntry | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;

    // "new entry" starts a new stat block
    const newEntryMatch = line.match(/^new\s+entry\s+"([^"]+)"/i);
    if (newEntryMatch) {
      if (current) entries.push(current);
      current = {
        name: newEntryMatch[1],
        type: "",
        fields: new Map(),
        sourceFile,
        sourceMod,
      };
      continue;
    }

    if (!current) continue;

    // type "X"
    const typeMatch = line.match(/^type\s+"([^"]+)"/i);
    if (typeMatch) {
      current.type = typeMatch[1];
      continue;
    }

    // using "ParentEntry"
    const usingMatch = line.match(/^using\s+"([^"]+)"/i);
    if (usingMatch) {
      current.using = usingMatch[1];
      continue;
    }

    // data "Key" "Value"
    const dataMatch = line.match(/^data\s+"([^"]+)"\s+"([^"]*)"/i);
    if (dataMatch) {
      current.fields.set(dataMatch[1], dataMatch[2]);
      continue;
    }
  }

  if (current) entries.push(current);
  return entries;
}

/**
 * Detect which stat file category this is based on filename.
 */
export function statFileCategory(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.startsWith("skill_")) return "Skill";
  if (lower.startsWith("status_") || lower === "statusdata.txt") return "Status";
  if (lower === "weapon.txt") return "Weapon";
  if (lower === "armor.txt") return "Armor";
  if (lower === "character.txt") return "Character";
  if (lower === "potion.txt") return "Potion";
  if (lower === "object.txt") return "Object";
  if (lower === "deltamodifier.txt") return "DeltaModifier";
  return "Unknown";
}
