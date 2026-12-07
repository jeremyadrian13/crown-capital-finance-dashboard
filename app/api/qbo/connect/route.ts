import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { buildAuthorizeUrl } from "@/lib/qbo/oauth";
import { isEntityKey } from "@/lib/entities";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Admin starts the connection for one entity: /api/qbo/connect?entity=resources */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user?.isAdmin) return new NextResponse("Only admins can connect QuickBooks.", { status: 403 });

  const entity = req.nextUrl.searchParams.get("entity");
  if (!isEntityKey(entity)) return new NextResponse("Unknown entity", { status: 400 });

  const state = crypto.randomBytes(24).toString("hex");
  const res = NextResponse.redirect(buildAuthorizeUrl(state));
  res.cookies.set("qbo_oauth", JSON.stringify({ state, entity, by: user.email }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/qbo/callback",
    maxAge: 600,
  });
  return res;
}
