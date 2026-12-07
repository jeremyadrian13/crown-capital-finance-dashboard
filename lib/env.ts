export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

export function csvEnv(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export type QboEnv = "sandbox" | "production";

export function qboEnv(): QboEnv {
  const v = process.env.QBO_ENV ?? "sandbox";
  if (v !== "sandbox" && v !== "production") throw new Error(`QBO_ENV must be sandbox or production, got "${v}"`);
  return v;
}
