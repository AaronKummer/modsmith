// --- Parsed mod data ---

export interface ModInfo {
  name: string;
  uuid: string;
  folder: string;
  author?: string;
  description?: string;
  sourceDir: string;
}

// Stats (Weapon.txt, Armor.txt, Skill_*.txt, Status_*.txt, etc.)
export interface StatEntry {
  name: string;
  type: string;           // "Weapon", "SkillData", "Armor", "StatusData", "Potion", etc.
  using?: string;          // inheritance parent
  fields: Map<string, string>;
  sourceFile: string;
  sourceMod: string;
}

// Osiris goal scripts
export interface OsirisGoal {
  name: string;
  parent?: string;
  initSection: string[];
  rules: OsirisRule[];
  procedures: OsirisProcedure[];
  queries: OsirisQuery[];
  databases: string[];      // DB_ names written to
  sourceFile: string;
  sourceMod: string;
}

export interface OsirisRule {
  trigger: string;
  conditions: string[];
  actions: string[];
  raw: string;
}

export interface OsirisProcedure {
  name: string;
  raw: string;
}

export interface OsirisQuery {
  name: string;
  raw: string;
}

// Treasure tables
export interface TreasureTable {
  name: string;
  subtables: TreasureSubtable[];
  sourceFile: string;
  sourceMod: string;
}

export interface TreasureSubtable {
  category: string;       // "object" | "startlevel" | "endlevel" etc.
  entries: string[];
}

// --- Conflict analysis ---

export type ConflictSeverity = "info" | "mergeable" | "conflict";

export interface Conflict {
  severity: ConflictSeverity;
  category: string;        // "stat", "osiris", "treasure", "template"
  entryName: string;
  entryType: string;
  mods: string[];          // which mods are involved
  details: FieldConflict[];
  suggestion?: string;
}

export interface FieldConflict {
  field: string;
  values: { mod: string; value: string }[];
}

// --- Parsed mod bundle ---

export interface ParsedMod {
  info: ModInfo;
  stats: Map<string, StatEntry>;
  osirisGoals: Map<string, OsirisGoal>;
  treasureTables: Map<string, TreasureTable>;
}
