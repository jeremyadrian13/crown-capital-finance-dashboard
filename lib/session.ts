import { auth } from "@/auth";
import { csvEnv } from "@/lib/env";

export type AppUser = { email: string; name: string | null; isAdmin: boolean };

/**
 * Local-only escape hatch so a developer can run `next dev` before the Entra app
 * is registered. Impossible in production builds (NODE_ENV) and on Vercel.
 */
export function devBypassEmail(): string | null {
  if (process.env.NODE_ENV !== "development" || process.env.VERCEL) return null;
  return process.env.DEV_AUTH_BYPASS_EMAIL?.toLowerCase() || null;
}

export function isAdminEmail(email: string): boolean {
  return csvEnv("ADMIN_EMAILS").includes(email.toLowerCase());
}

export async function currentUser(): Promise<AppUser | null> {
  const bypass = devBypassEmail();
  if (bypass) return { email: bypass, name: "Local developer", isAdmin: true };
  const s = await auth();
  const email = s?.user?.email?.toLowerCase();
  if (!email || !csvEnv("ALLOWED_EMAILS").includes(email)) return null; // re-check: allow-list can shrink mid-session
  return { email, name: s?.user?.name ?? null, isAdmin: isAdminEmail(email) };
}

export class ForbiddenError extends Error {
  constructor() {
    super("Admins only");
    this.name = "ForbiddenError";
  }
}

export async function requireAdmin(): Promise<AppUser> {
  const u = await currentUser();
  if (!u?.isAdmin) throw new ForbiddenError();
  return u;
}
