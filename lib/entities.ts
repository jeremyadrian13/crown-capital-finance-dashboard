/**
 * Crown Capital's three QuickBooks company files. Each one is its own Intuit
 * realm with its own OAuth connection (decisions.md, Round 2).
 */
export const ENTITIES = [
  { key: "resources", name: "Crown Capital Resources, LLC", short: "Resources LLC" },
  { key: "fund", name: "Crown Capital Income Fund, LP", short: "Income Fund LP" },
  { key: "reit", name: "Crown Capital REIT LLC", short: "REIT LLC" },
] as const;

export type EntityKey = (typeof ENTITIES)[number]["key"];
export type Entity = (typeof ENTITIES)[number];

export function isEntityKey(v: unknown): v is EntityKey {
  return typeof v === "string" && ENTITIES.some((e) => e.key === v);
}

export function getEntity(key: EntityKey): Entity {
  const e = ENTITIES.find((x) => x.key === key);
  if (!e) throw new Error(`Unknown entity: ${key}`);
  return e;
}

/** Assumed Resources LLC until David confirms (decisions.md, Pending #5). */
export function defaultEntity(): Entity {
  const k = process.env.DEFAULT_ENTITY;
  return getEntity(isEntityKey(k) ? k : "resources");
}
