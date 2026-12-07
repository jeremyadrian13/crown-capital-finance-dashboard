import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { exchangeCode } from "@/lib/qbo/oauth";
import { saveConnection, setCompanyName, RealmInUseError } from "@/lib/qbo/tokens";
import { companyInfo } from "@/lib/qbo/client";
import { isEntityKey, type EntityKey } from "@/lib/entities";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

function back(req: NextRequest, params: Record<string, string>) {
  const url = new URL("/settings/quickbooks", req.url);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url);
  res.cookies.set("qbo_oauth", "", { path: "/api/qbo/callback", maxAge: 0 });
  return res;
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user?.isAdmin) return new NextResponse("Only admins can connect QuickBooks.", { status: 403 });

  const p = req.nextUrl.searchParams;
  let saved: { state?: string; entity?: string; by?: string } = {};
  try { saved = JSON.parse(req.cookies.get("qbo_oauth")?.value ?? "{}"); } catch { /* fall through */ }

  const state = p.get("state") ?? "";
  if (!saved.state || !safeEqual(state, saved.state) || saved.by !== user.email) {
    return back(req, { error: "Connection attempt expired or didn't match. Please try again." });
  }
  if (!isEntityKey(saved.entity)) return back(req, { error: "Unknown entity." });
  const entity: EntityKey = saved.entity;

  if (p.get("error")) return back(req, { entity, error: p.get("error") === "access_denied" ? "Access was declined in QuickBooks." : `QuickBooks returned: ${p.get("error")}` });

  const code = p.get("code");
  const realmId = p.get("realmId");
  if (!code || !realmId || !/^\d+$/.test(realmId)) return back(req, { entity, error: "QuickBooks didn't return a company ID." });

  try {
    const tokens = await exchangeCode(code);
    await saveConnection({ entityKey: entity, realmId, tokens, connectedBy: user.email });
    // First read-only call: confirm which company was connected.
    const info = await companyInfo(entity, realmId);
    await setCompanyName(entity, info.CompanyInfo?.CompanyName ?? "Unknown company");
    return back(req, { connected: entity });
  } catch (e) {
    const msg = e instanceof RealmInUseError ? e.message : "Couldn't finish connecting. Check the server logs and try again.";
    if (!(e instanceof RealmInUseError)) console.error("qbo callback failed:", e instanceof Error ? e.message : e);
    return back(req, { entity, error: msg });
  }
}
