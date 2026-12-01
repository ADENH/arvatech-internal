import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * The TOTP secret encryption key from env `TOTP_ENC_KEY` (32 bytes, base64). Read at use, not at import,
 * so modules load without it; a missing or malformed key fails loudly instead of weakening encryption.
 */
function key(): Buffer {
  const raw = process.env.TOTP_ENC_KEY?.trim();
  if (!raw) throw new Error("TOTP_ENC_KEY is not set (32 random bytes, base64; generate with: openssl rand -base64 32)");
  const buf = BASE64_RE.test(raw) ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (buf.length !== KEY_BYTES) {
    throw new Error(`TOTP_ENC_KEY must be ${KEY_BYTES} bytes encoded as base64 (generate with: openssl rand -base64 32)`);
  }
  return buf;
}

/** AES-256-GCM with a random 12-byte IV. Output: base64(iv | tag | ciphertext). */
export function encryptSecret(plain: string): string {
  const k = key();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, k, iv, { authTagLength: TAG_BYTES });
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

/** Inverse of encryptSecret. Throws if the value was tampered with, truncated or encrypted under another key. */
export function decryptSecret(enc: string): string {
  const k = key();
  const buf = Buffer.from(enc, "base64");
  if (buf.length < IV_BYTES + TAG_BYTES) throw new Error("encrypted secret is malformed");
  const iv = buf.subarray(0, IV_BYTES);
  const tag = buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ct = buf.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, k, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}
