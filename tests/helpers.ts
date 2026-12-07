import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { setDbForTests, schema, type Db } from "@/lib/db";

export function setTestEnv() {
  process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
  process.env.QBO_CLIENT_ID = "test-client";
  process.env.QBO_CLIENT_SECRET = "test-secret";
  process.env.QBO_REDIRECT_URI = "http://localhost:3000/api/qbo/callback";
  process.env.QBO_ENV = "sandbox";
}

/** Fresh in-memory Postgres with the real migrations applied. */
export async function freshDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  setDbForTests(db);
  return db;
}

export const tokenSet = (n: number) => ({
  access_token: `access-${n}`,
  refresh_token: `refresh-${n}`,
  expires_in: 3600,
  x_refresh_token_expires_in: 8_640_000,
  token_type: "bearer",
});

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
