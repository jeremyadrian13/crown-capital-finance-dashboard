import crypto from "node:crypto";

/**
 * AES-256-GCM encryption for OAuth tokens at rest.
 * Format: v1.<iv>.<authTag>.<ciphertext>, each part base64url.
 * The key is TOKEN_ENCRYPTION_KEY (32 random bytes, base64). Tokens are never logged.
 */
const VERSION = "v1";

function loadKey(raw = process.env.TOKEN_ENCRYPTION_KEY): Buffer {
  if (!raw) throw new Error("Missing TOKEN_ENCRYPTION_KEY");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return key;
}

export function encrypt(plain: string, rawKey?: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", loadKey(rawKey), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decrypt(blob: string, rawKey?: string): string {
  const [v, iv, tag, ct] = blob.split(".");
  if (v !== VERSION || !iv || !tag || ct === undefined) throw new Error("Unrecognized encrypted token format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", loadKey(rawKey), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}
