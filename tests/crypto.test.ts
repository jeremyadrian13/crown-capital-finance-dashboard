import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import { encrypt, decrypt } from "@/lib/crypto";

const key = () => crypto.randomBytes(32).toString("base64");

describe("token encryption (AES-256-GCM)", () => {
  it("round-trips and never stores the plaintext", () => {
    const k = key();
    const blob = encrypt("AB11-secret-refresh-token", k);
    expect(blob).not.toContain("secret");
    expect(decrypt(blob, k)).toBe("AB11-secret-refresh-token");
  });
  it("uses a fresh IV every time", () => {
    const k = key();
    expect(encrypt("same", k)).not.toBe(encrypt("same", k));
  });
  it("rejects tampered ciphertext", () => {
    const k = key();
    const parts = encrypt("token", k).split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."), k)).toThrow();
  });
  it("rejects the wrong key", () => {
    expect(() => decrypt(encrypt("token", key()), key())).toThrow();
  });
  it("requires a 32-byte key", () => {
    expect(() => encrypt("x", Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
  });
});
