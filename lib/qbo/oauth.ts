/**
 * Intuit OAuth 2.0 endpoints ONLY: authorize, token exchange/refresh, revoke.
 *
 * These are the only POSTs the app makes to Intuit, and none of them touch
 * accounting data. This file must never reference the Accounting API hosts
 * or company data paths; scripts/check-qbo-readonly.mjs enforces that.
 * All accounting data goes through lib/qbo/client.ts (GET only).
 */
import { requireEnv } from "@/lib/env";

const AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
export const SCOPE = "com.intuit.quickbooks.accounting"; // Accounting only. No Payments, no Payroll.

export type TokenSet = {
  access_token: string;
  refresh_token: string;
  expires_in: number; // seconds (~3600)
  x_refresh_token_expires_in: number; // seconds (~100 days, rolling)
  token_type?: string;
};

/** Thrown when Intuit says the refresh token is no longer valid (lapsed or revoked). */
export class ConnectionLapsedError extends Error {
  constructor(msg = "QuickBooks connection has lapsed or was revoked. An admin must reconnect.") {
    super(msg);
    this.name = "ConnectionLapsedError";
  }
}

function basicAuth(): string {
  return "Basic " + Buffer.from(`${requireEnv("QBO_CLIENT_ID")}:${requireEnv("QBO_CLIENT_SECRET")}`).toString("base64");
}

export function buildAuthorizeUrl(state: string): string {
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: requireEnv("QBO_CLIENT_ID"),
    response_type: "code",
    scope: SCOPE,
    redirect_uri: requireEnv("QBO_REDIRECT_URI"),
    state,
  }).toString();
  return url.toString();
}

async function tokenRequest(body: Record<string, string>): Promise<TokenSet> {
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const text = await r.text();
  if (!r.ok) {
    // Never include token values in errors. Intuit's error body is {error, error_description}.
    let code = "";
    try { code = JSON.parse(text).error ?? ""; } catch { /* ignore */ }
    if (code === "invalid_grant") throw new ConnectionLapsedError();
    throw new Error(`Intuit token endpoint returned ${r.status}${code ? ` (${code})` : ""}`);
  }
  const t = JSON.parse(text) as TokenSet;
  if (!t.access_token || !t.refresh_token) throw new Error("Intuit token response missing tokens");
  return t;
}

export function exchangeCode(code: string): Promise<TokenSet> {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: requireEnv("QBO_REDIRECT_URI") });
}

/** Every refresh can return a NEW refresh token. Callers must persist it. */
export function refreshTokens(refreshToken: string): Promise<TokenSet> {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

export async function revokeToken(token: string): Promise<void> {
  const r = await fetch(REVOKE_URL, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ token }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Intuit revoke endpoint returned ${r.status}`);
}
