import "server-only"

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto"

// AES-256-GCM encryption for API secrets saved in the database.
// Stored format: v1:<iv>:<auth tag>:<ciphertext>, each part base64.

function key(): Buffer {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY
  if (!raw) throw new Error("CREDENTIALS_ENCRYPTION_KEY is not set.")
  const buf = Buffer.from(raw, "base64")
  if (buf.length !== 32) throw new Error("CREDENTIALS_ENCRYPTION_KEY must be 32 bytes (base64).")
  return buf
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(), iv)
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":")
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(":")
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Saved secret has an unknown format.")
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"))
  decipher.setAuthTag(Buffer.from(tag, "base64"))
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8")
}

/**
 * The key background jobs send to the database. It's derived from the encryption key, so there's no extra
 * secret to look after; the database only stores its SHA-256 hash (private.job_key).
 */
export function jobKey(): string {
  return createHmac("sha256", key()).update("dakghor-jobs-v1").digest("hex")
}
