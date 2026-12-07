import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

let db: Db | null = null;

/**
 * Neon over WebSockets (Pool), not HTTP: token refresh needs a real
 * transaction with SELECT … FOR UPDATE so two runs can't race.
 */
export function getDb(): Db {
  if (db) return db;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Missing DATABASE_URL. Connect Neon from the Vercel Marketplace.");
  db = drizzle(new Pool({ connectionString: url }), { schema }) as unknown as Db;
  return db;
}

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/** Tests only: swap in an in-memory Postgres. */
export function setDbForTests(d: Db | null): void {
  db = d;
}

export { schema };
