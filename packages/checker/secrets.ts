import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// Passwords, header values and webhook addresses are stored encrypted with a
// key that only the backend has (SECRETS_KEY), so a copy of the database does
// not give them away. Each is tied to the row it belongs to: moved to another
// row it does not open. Losing the key means typing them in again.

const PREFIX = "v1";

const key = () => {
  const secret = process.env.SECRETS_KEY || "";
  if (secret.length < 32) throw new Error("SECRETS_KEY is missing or shorter than 32 characters");
  return Buffer.from(hkdfSync("sha256", secret, "avadhi", "stored secrets", 32));
};

export const canStoreSecrets = () => (process.env.SECRETS_KEY || "").length >= 32;

export function seal(plain: string, owner: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(owner));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [PREFIX, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function open(sealed: string, owner: string): string {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== PREFIX || !iv || !tag || data === undefined) throw new Error("Not a stored secret");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
