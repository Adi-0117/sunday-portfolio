// Sealing small secrets (a Gmail refresh token, a PAN) before they reach the database:
// AES-256-GCM with SUNDAY_DATA_KEY (32 random bytes, base64). Format, shared with the
// worker's sealed.py: "v1." + base64url(nonce[12] | ciphertext | tag[16]). The purpose
// ("gmail-token", "pan") is bound in as associated data, so one can't be opened as the other.
// Pure apart from the key, so it's unit-tested.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type Purpose = "gmail-token" | "pan" | "gmail-oauth";

export function dataKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = env.SUNDAY_DATA_KEY ?? "";
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function seal(plain: string, purpose: Purpose, key: Buffer): string {
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, nonce);
  c.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "v1." + Buffer.concat([nonce, body, c.getAuthTag()]).toString("base64url");
}

/** The plain text, or null if the box was tampered with, sealed for another purpose, or with another key. */
export function unseal(box: string, purpose: Purpose, key: Buffer): string | null {
  if (!box.startsWith("v1.")) return null;
  const raw = Buffer.from(box.slice(3), "base64url");
  if (raw.length < 12 + 16) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAAD(Buffer.from(purpose));
    d.setAuthTag(raw.subarray(raw.length - 16));
    return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** A PAN as the statements use it: five letters, four digits, a letter, in capitals. */
export function cleanPan(input: string): string | null {
  const pan = input.replace(/\s/g, "").toUpperCase();
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) ? pan : null;
}
