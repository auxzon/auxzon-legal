import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const token = () => randomBytes(32).toString("base64url");
export const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");

/** AES-256-GCM. `context` ties the result to one record, so it cannot be swapped with another's. */
export function seal(key: Buffer, data: Buffer, context: string): Buffer {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function open(key: Buffer, sealed: Buffer, context: string): Buffer {
  const d = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(context)).setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
}

/** The master key. While it is being changed, what the previous key locked can still be opened. New things always use the current one. */
export class MasterKey {
  private keys: Buffer[];
  constructor(now: string, previous?: string) { this.keys = [now, ...(previous ? [previous] : [])].map((k) => Buffer.from(k, "base64")); }
  seal(data: Buffer, context: string) { return seal(this.keys[0]!, data, context); }
  open(sealed: Buffer, context: string) {
    for (const k of this.keys.slice(0, -1)) try { return open(k, sealed, context); } catch { /* perhaps the previous key */ }
    return open(this.keys.at(-1)!, sealed, context);
  }
  current(sealed: Buffer, context: string) { try { open(this.keys[0]!, sealed, context); return true; } catch { return false; } }
}

// Two-step codes (RFC 6238: SHA-1, 6 digits, 30 seconds), as authenticator apps expect.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(b: Buffer) {
  let bits = "", out = "";
  for (const x of b) bits += x.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}
export function totp(secret: Buffer, step: number) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", secret).update(c).digest(), o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
export const currentStep = () => Math.floor(Date.now() / 30000);
/** The time step the code belongs to, or null. One step either side allows for clock drift. */
export function matchTotp(secret: Buffer, code: string): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = currentStep();
  for (const s of [now, now - 1, now + 1]) if (timingSafeEqual(Buffer.from(totp(secret, s)), Buffer.from(code))) return s;
  return null;
}
