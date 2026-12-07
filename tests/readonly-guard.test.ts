import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.resolve("scripts/check-qbo-readonly.mjs");
const run = (root: string) => spawnSync(process.execPath, [SCRIPT, root], { encoding: "utf8" });

/** Copy the real client + oauth into a scratch repo, then add a violation. */
function scratch(extra: Record<string, string> = {}, clientPatch?: (s: string) => string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qbo-guard-"));
  fs.mkdirSync(path.join(dir, "lib/qbo"), { recursive: true });
  const client = fs.readFileSync("lib/qbo/client.ts", "utf8");
  fs.writeFileSync(path.join(dir, "lib/qbo/client.ts"), clientPatch ? clientPatch(client) : client);
  fs.copyFileSync("lib/qbo/oauth.ts", path.join(dir, "lib/qbo/oauth.ts"));
  for (const [f, src] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), src);
  }
  return dir;
}

describe("check-qbo-readonly", () => {
  it("passes on this repo", () => {
    const r = run(process.cwd());
    expect(r.stdout + r.stderr).toContain("passed");
    expect(r.status).toBe(0);
  });

  it("fails if another file calls the Accounting API", () => {
    const r = run(scratch({ "app/api/x/route.ts": `fetch("https://quickbooks.api.intuit.com/v3/company/1/invoice", { method: "POST" })` }));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/app\/api\/x\/route\.ts: references the QuickBooks Accounting API/);
  });

  it("fails if the client gains a write method", () => {
    const r = run(scratch({}, (s) => s.replace('method: "GET"', 'method: "POST"')));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/write verb|literal "GET"/);
  });

  it("fails if the client sends a body", () => {
    const r = run(scratch({}, (s) => s.replace('method: "GET",', 'method: "GET", body: "x",')));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/request body/);
  });

  it("fails if a write-capable SDK is added", () => {
    const r = run(scratch({ "package.json": `{"dependencies":{"node-quickbooks":"^2.0.0"}}` }));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/node-quickbooks/);
  });

  it("fails if the OAuth module talks to another host", () => {
    const dir = scratch();
    fs.appendFileSync(path.join(dir, "lib/qbo/oauth.ts"), `\nconst X = "https://quickbooks.api.intuit.com";\n`);
    const r = run(dir);
    expect(r.status).toBe(1);
  });
});
