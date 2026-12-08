import { NextResponse } from "next/server";
import { isScope, SCOPE_COOKIE, scopeOf } from "@/lib/fin/load";

/** Sets the entity selector cookie and goes back to a same-site path. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  // One `e` (a company, "all" or "a+b"), or several from the combine checkboxes.
  const list = url.searchParams.getAll("e");
  const e = list.length > 1 ? scopeOf(list) : list[0] ?? null;
  const next = url.searchParams.get("next") ?? "/";
  const safe = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const res = NextResponse.redirect(new URL(safe, url.origin), 303);
  if (isScope(e)) res.cookies.set(SCOPE_COOKIE, e, { path: "/", sameSite: "lax", httpOnly: true, secure: url.protocol === "https:", maxAge: 60 * 60 * 24 * 365 });
  return res;
}
