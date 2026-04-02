import { TreasureTable, TreasureSubtable } from "../types.js";

/**
 * Parse DOS2 TreasureTable.txt files.
 *
 * Format:
 *   new treasuretable "TableName"
 *   new subtable "Category,Count"
 *   object category "EntryName",1,0,0,0,0,0,0,0
 *   ...
 *
 * Also handles one-line "new treasuretable" declarations that override existing tables.
 */
export function parseTreasureFile(
  content: string,
  sourceFile: string,
  sourceMod: string
): TreasureTable[] {
  const tables: TreasureTable[] = [];
  let current: TreasureTable | null = null;
  let currentSubtable: TreasureSubtable | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;

    // new treasuretable "Name"
    const tableMatch = line.match(/^new\s+treasuretable\s+"([^"]+)"/i);
    if (tableMatch) {
      if (current) tables.push(current);
      current = {
        name: tableMatch[1],
        subtables: [],
        sourceFile,
        sourceMod,
      };
      currentSubtable = null;
      continue;
    }

    if (!current) continue;

    // new subtable "Category,Count"
    const subtableMatch = line.match(/^new\s+subtable\s+"([^"]+)"/i);
    if (subtableMatch) {
      currentSubtable = {
        category: subtableMatch[1],
        entries: [],
      };
      current.subtables.push(currentSubtable);
      continue;
    }

    // object category "EntryName",...
    const objectMatch = line.match(/^object\s+category\s+"([^"]+)"/i);
    if (objectMatch && currentSubtable) {
      currentSubtable.entries.push(line);
      continue;
    }
  }

  if (current) tables.push(current);
  return tables;
}
