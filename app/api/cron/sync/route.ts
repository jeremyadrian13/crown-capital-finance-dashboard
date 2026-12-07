import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { syncAll } from "@/lib/sync/run";

// Vercel Cron calls this daily (vercel.json) with "Authorization: Bearer $CRON_SECRET".
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 500 });
  if (!authorized(req.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const results = await syncAll("cron");
  const failed = results.filter((r) => r.status === "failed");
  // Summary only: no tokens, no financial figures beyond the check status.
  return NextResponse.json(
    { ok: failed.length === 0, results: results.map(({ entity, runId, status, calls, rows, error }) => ({ entity, runId, status, calls, rows, error })) },
    { status: failed.length ? 500 : 200 },
  );
}
