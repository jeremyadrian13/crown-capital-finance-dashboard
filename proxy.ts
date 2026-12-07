import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { devBypassEmail } from "@/lib/session";

/**
 * Everything requires sign-in except the sign-in page itself, Auth.js's own
 * routes, and the /legal pages Intuit requires to be public.
 * (The QuickBooks OAuth callback also requires sign-in: the admin's browser
 * is signed in when Intuit sends them back.)
 * /api/cron/* checks CRON_SECRET itself; Vercel Cron has no session.
 */
const PUBLIC = [/^\/signin$/, /^\/api\/auth\//, /^\/api\/cron\//, /^\/legal(\/|$)/];

export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.some((re) => re.test(pathname)) || devBypassEmail() || req.auth) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const url = new URL("/signin", req.nextUrl.origin);
  url.searchParams.set("callbackUrl", pathname + search);
  return NextResponse.redirect(url);
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
