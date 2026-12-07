#!/usr/bin/env node
/**
 * CI guard: QuickBooks access stays read-only.
 *
 * Fails (exit 1) if:
 *  1. Any source file other than lib/qbo/client.ts references the Accounting API
 *     (quickbooks.api.intuit.com, sandbox-quickbooks.api.intuit.com, or /v3/company).
 *  2. Any source file other than lib/qbo/client.ts or lib/qbo/oauth.ts mentions intuit.com at all.
 *  3. lib/qbo/client.ts contains a write verb (POST/PUT/PATCH/DELETE), a `method:` that
 *     isn't "GET", a request `body`, or a sparse/batch/upload endpoint.
 *  4. lib/qbo/oauth.ts talks to anything other than Intuit's OAuth hosts.
 *  5. A QuickBooks SDK with write methods is installed or imported (node-quickbooks, intuit-oauth).
 *
 * Usage: node scripts/check-qbo-readonly.mjs [repoRoot]
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? ".");
const CLIENT = "lib/qbo/client.ts";
const OAUTH = "lib/qbo/oauth.ts";
const SELF = "scripts/check-qbo-readonly.mjs";
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "coverage", "drizzle", "tests", ".vercel", "out"]);
const EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"]);
const ACCOUNTING = /(sandbox-)?quickbooks\.api\.intuit\.com|\/v3\/company/i;
const OAUTH_HOSTS = new Set(["appcenter.intuit.com", "oauth.platform.intuit.com", "developer.api.intuit.com"]);
const BANNED_PKGS = ["node-quickbooks", "intuit-oauth", "quickbooks-node-promise"];

const errors = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);

function* walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (!SKIP_DIRS.has(ent.name)) yield* walk(path.join(dir, ent.name));
    } else if (EXTS.has(path.extname(ent.name))) {
      yield path.join(dir, ent.name);
    }
  }
}

for (const abs of walk(root)) {
  const rel = path.relative(root, abs).split(path.sep).join("/");
  if (rel === SELF || rel === "package-lock.json") continue;
  const src = fs.readFileSync(abs, "utf8");

  if (rel !== CLIENT && ACCOUNTING.test(src)) fail(rel, "references the QuickBooks Accounting API; only lib/qbo/client.ts may");
  if (rel !== CLIENT && rel !== OAUTH && /intuit\.com/i.test(src)) fail(rel, "references an intuit.com host; only lib/qbo/client.ts and lib/qbo/oauth.ts may");

  for (const p of BANNED_PKGS) {
    if (new RegExp(`from\\s+["']${p}["']|require\\(\\s*["']${p}["']\\s*\\)`).test(src)) fail(rel, `imports ${p} (has write methods; use lib/qbo/client.ts)`);
    if (rel === "package.json" && new RegExp(`"${p}"\\s*:`).test(src)) fail(rel, `depends on ${p} (has write methods)`);
  }
}

// Rule 3: the client itself
const clientPath = path.join(root, CLIENT);
if (!fs.existsSync(clientPath)) {
  fail(CLIENT, "missing");
} else {
  const code = fs
    .readFileSync(clientPath, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "") // ignore comments when scanning
    .replace(/\/\/.*$/gm, "");
  if (/\b(POST|PUT|PATCH|DELETE)\b/.test(code)) fail(CLIENT, "contains a write verb (POST/PUT/PATCH/DELETE)");
  const methods = [...code.matchAll(/method\s*:\s*([^,}\n]+)/g)].map((m) => m[1].trim());
  if (methods.length === 0) fail(CLIENT, 'no explicit method: "GET" found on fetch');
  for (const m of methods) if (!/^["'`]GET["'`]$/.test(m)) fail(CLIENT, `fetch method must be the literal "GET", found ${m}`);
  if (/\bbody\s*:/.test(code)) fail(CLIENT, "sends a request body");
  if (/[?&/]operation=|\/batch\b|\/upload\b|sparse/i.test(code)) fail(CLIENT, "references a write-style endpoint (batch/upload/sparse/operation=)");
  const fetches = (code.match(/\bfetch\s*\(/g) ?? []).length;
  if (fetches !== 1) fail(CLIENT, `expected exactly one fetch() call, found ${fetches}`);
}

// Rule 4: OAuth module only talks to OAuth hosts
const oauthPath = path.join(root, OAUTH);
if (fs.existsSync(oauthPath)) {
  const code = fs.readFileSync(oauthPath, "utf8");
  for (const m of code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    if (!OAUTH_HOSTS.has(m[1].toLowerCase())) fail(OAUTH, `unexpected host ${m[1]}`);
  }
}

if (errors.length) {
  console.error("✗ QuickBooks read-only check FAILED:\n  " + errors.join("\n  "));
  process.exit(1);
}
console.log("✓ QuickBooks read-only check passed: one GET-only client, OAuth isolated, no write SDKs.");
