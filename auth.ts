import NextAuth from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { csvEnv } from "@/lib/env";

/** Tenant ID from AUTH_MICROSOFT_ENTRA_ID_ISSUER (https://login.microsoftonline.com/<tenant>/v2.0). */
function configuredTenant(): string | null {
  const m = (process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ?? "").match(/login\.microsoftonline\.com\/([^/]+)\//i);
  const t = m?.[1]?.toLowerCase() ?? null;
  // Multi-tenant issuers would let any Microsoft account in. Refuse them.
  return t && !["common", "organizations", "consumers"].includes(t) ? t : null;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [MicrosoftEntraID],
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 }, // one working day
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    signIn({ profile }) {
      const tenant = configuredTenant();
      if (!tenant || !profile) return false;
      if (String(profile.tid ?? "").toLowerCase() !== tenant) return false;
      const email = String(profile.email ?? profile.preferred_username ?? "").toLowerCase();
      return Boolean(email) && csvEnv("ALLOWED_EMAILS").includes(email);
    },
    jwt({ token, profile }) {
      if (profile) token.email = String(profile.email ?? profile.preferred_username ?? "").toLowerCase();
      return token;
    },
    session({ session, token }) {
      if (session.user && typeof token.email === "string") session.user.email = token.email;
      return session;
    },
  },
});
