import { z } from "zod";

import { gstin } from "./gst";

const blank = (v: unknown) => (v === "" ? undefined : v);
const schema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_APP_URL: z.string().min(1),
  DATABASE_AUTH_URL: z.string().min(1),
  MASTER_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes in base64"),
  MASTER_KEY_PREVIOUS: z.preprocess(blank, z.string().refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes in base64").optional()),
  // The socket of the file reader in its own container. Without it the reader is a process beside the API.
  READER_SOCKET: z.preprocess(blank, z.string().startsWith("/").optional()),
  CLAMAV_HOST: z.preprocess(blank, z.string().optional()),
  CLAMAV_PORT: z.preprocess(blank, z.coerce.number().int().default(3310)),
  WEB_ORIGIN: z.string().url().transform((u) => new URL(u).origin),
  API_PORT: z.coerce.number().default(4000),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  STORAGE: z.enum(["local", "s3"]).default("local"),
  LOCAL_STORAGE_DIR: z.string().default("../../.data/files"),
  S3_BUCKET: z.preprocess(blank, z.string().optional()),
  S3_REGION: z.string().default("ap-south-1"),
  S3_ENDPOINT: z.preprocess(blank, z.string().url().optional()),
  S3_ACCESS_KEY_ID: z.preprocess(blank, z.string().optional()),
  S3_SECRET_ACCESS_KEY: z.preprocess(blank, z.string().optional()),
  SMTP_URL: z.preprocess(blank, z.string().optional()),
  ALERT_EMAIL: z.preprocess(blank, z.string().email().optional()),
  BACKUP_ALERT_HOURS: z.preprocess(blank, z.coerce.number().int().min(0).optional()),
  AI_PROVIDER: z.enum(["none", "claude"]).default("none"),
  ANTHROPIC_API_KEY: z.preprocess(blank, z.string().optional()),
  AI_MODEL: z.preprocess(blank, z.string().optional()),
  AI_PRICE_IN: z.preprocess(blank, z.coerce.number().positive().max(1000).optional()),
  AI_PRICE_OUT: z.preprocess(blank, z.coerce.number().positive().max(1000).optional()),
  // Other models that may answer when a safety filter stops the first one: model=in/out, model=in/out.
  AI_PRICES_OTHER: z.preprocess(blank, z.string().optional()).transform((s, ctx) => {
    const m: Record<string, { in: number; out: number }> = {};
    for (const part of (s ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
      const x = /^([\w.:-]+)\s*=\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(part), i = Number(x?.[2]), o = Number(x?.[3]);
      if (!x || !(i > 0 && i <= 1000 && o > 0 && o <= 1000)) { ctx.addIssue({ code: "custom", message: "write it as model=in/out, with a comma between models, for example some-model=4/20, other-model=5/25" }); return z.NEVER; }
      m[x[1]!] = { in: i, out: o };
    }
    return m;
  }),
  // "test" is a stand-in: nobody pays, and buttons play the part of the payment company.
  PAYMENTS: z.enum(["none", "test"]).default("none"),
  // Rupees a month, before GST.
  PRICE_SOLO: z.preprocess(blank, z.coerce.number().int().min(1).max(1_000_000).optional()),
  PRICE_PROFESSIONAL: z.preprocess(blank, z.coerce.number().int().min(1).max(1_000_000).optional()),
  PRICE_FIRM: z.preprocess(blank, z.coerce.number().int().min(1).max(1_000_000).optional()),
  // Optional. How many months a year costs, such as 10. Without it nobody is offered a year.
  YEAR_MONTHS: z.preprocess(blank, z.coerce.number().min(1).max(12).optional()),
  // Optional. Rupees a month for one more person than a plan has. Without it nobody is offered extra places.
  PRICE_PLACE: z.preprocess(blank, z.coerce.number().int().min(1).max(1_000_000).optional()),
  SELLER_NAME: z.preprocess(blank, z.string().max(200).optional()),
  SELLER_ADDRESS: z.preprocess(blank, z.string().max(500).optional()),
  SELLER_GSTIN: z.preprocess(blank, z.string().refine(gstin, "is not a correct GSTIN").optional()),
  SELLER_SAC: z.preprocess(blank, z.string().regex(/^\d{4,8}$/).optional()),
  MAIL_FROM: z.string().default("Auxzon Legal <no-reply@example.com>"),
}).superRefine((c, ctx) => {
  const need = (ok: unknown, message: string) => { if (!ok) ctx.addIssue({ code: "custom", message }); };
  if (c.STORAGE === "s3") need(c.S3_BUCKET, "S3_BUCKET is needed when STORAGE=s3");
  if (c.AI_PROVIDER === "claude") need(c.ANTHROPIC_API_KEY && c.AI_MODEL, "ANTHROPIC_API_KEY and AI_MODEL are needed when AI_PROVIDER=claude");
  if (c.AI_PROVIDER === "claude") need(c.AI_PRICE_IN && c.AI_PRICE_OUT, "AI_PRICE_IN and AI_PRICE_OUT are needed when AI_PROVIDER=claude, so that each firm's allowance works");
  if (c.PAYMENTS !== "none") need(c.PRICE_SOLO && c.PRICE_PROFESSIONAL && c.PRICE_FIRM && c.SELLER_NAME && c.SELLER_ADDRESS && c.SELLER_GSTIN && c.SELLER_SAC, "the three PRICE_ settings and the four SELLER_ settings are needed when PAYMENTS is on, because each payment makes a GST invoice");
  if (c.NODE_ENV === "production") {
    need(c.PAYMENTS !== "test", "PAYMENTS=test is a stand-in that gives out plans without payment. It cannot be used in production");
    const safe = (url: string) => /[?&]sslmode=verify-full\b/.test(url) || /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
    need(safe(c.DATABASE_APP_URL) && safe(c.DATABASE_AUTH_URL), "DATABASE_APP_URL and DATABASE_AUTH_URL need sslmode=verify-full in production, so that the connection is encrypted and goes to the right server");
    need(c.WEB_ORIGIN.startsWith("https://"), "WEB_ORIGIN must be https in production");
    need(c.STORAGE === "s3", "STORAGE must be s3 in production");
    need(c.READER_SOCKET, "READER_SOCKET is needed in production, so that uploaded files are opened away from the API and its keys");
    need(c.CLAMAV_HOST, "CLAMAV_HOST is needed in production, so that uploads are scanned for malware");
    need(c.SMTP_URL, "SMTP_URL is needed in production");
    need(c.ALERT_EMAIL, "ALERT_EMAIL is needed in production, so that someone hears when something breaks");
  }
});

export type Config = z.infer<typeof schema>;
export const CONFIG = Symbol("config");

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const r = schema.safeParse(env);
  // Names and reasons only: never print the values, they are secrets.
  if (!r.success) throw new Error("Bad configuration:\n" + r.error.issues.map((i) => `  ${i.path.join(".")} ${i.message}`).join("\n"));
  return r.data;
}
