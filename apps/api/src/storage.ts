import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Inject, Injectable } from "@nestjs/common";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CONFIG, Config } from "./config";

const s3Settings = (c: Pick<Config, "S3_REGION" | "S3_ENDPOINT" | "S3_ACCESS_KEY_ID" | "S3_SECRET_ACCESS_KEY">) => ({
  region: c.S3_REGION, endpoint: c.S3_ENDPOINT, forcePathStyle: !!c.S3_ENDPOINT,
  // Without keys in the settings, the SDK uses the server's own cloud identity.
  ...(c.S3_ACCESS_KEY_ID && c.S3_SECRET_ACCESS_KEY ? { credentials: { accessKeyId: c.S3_ACCESS_KEY_ID, secretAccessKey: c.S3_SECRET_ACCESS_KEY } } : {}),
});

/** Holds encrypted bytes only. Keys are built from UUIDs, never from file names. */
@Injectable()
export class Storage {
  private s3?: S3Client;
  constructor(@Inject(CONFIG) private c: Config) {
    if (c.STORAGE === "s3") this.s3 = new S3Client(s3Settings(c));
  }
  private path(key: string) { return join(this.c.LOCAL_STORAGE_DIR, key); }
  async put(key: string, body: Buffer) {
    if (this.s3) { await this.s3.send(new PutObjectCommand({ Bucket: this.c.S3_BUCKET, Key: key, Body: body })); return; }
    await mkdir(dirname(this.path(key)), { recursive: true });
    await writeFile(this.path(key), body, { mode: 0o600 });
  }
  async get(key: string): Promise<Buffer> {
    if (!this.s3) return readFile(this.path(key));
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.c.S3_BUCKET, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async remove(key: string) {
    if (this.s3) await this.s3.send(new DeleteObjectCommand({ Bucket: this.c.S3_BUCKET, Key: key }));
    else await rm(this.path(key), { force: true });
  }
}

/** Copies of the backups in the bucket, so that they outlive the server. They are encrypted before they get here. */
export class BackupCopies {
  private s3: S3Client; private bucket: string;
  constructor(e: Record<string, string | undefined>) {
    if (!e.S3_BUCKET) throw new Error("S3_BUCKET is needed when STORAGE=s3");
    this.bucket = e.S3_BUCKET; this.s3 = new S3Client(s3Settings({ S3_REGION: e.S3_REGION || "ap-south-1", S3_ENDPOINT: e.S3_ENDPOINT || undefined, S3_ACCESS_KEY_ID: e.S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY: e.S3_SECRET_ACCESS_KEY }));
  }
  /** A refused stream only says that the connection was cut. A small file first gives the real reason, such as a wrong key or region. */
  async add(file: string, name: string) {
    try { await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: "health/backup", Body: "ok" })); } catch (e: any) { throw new Error(`The backup could not be copied to the bucket: ${e.message || e.name}`); }
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: `backups/${name}`, Body: createReadStream(file), ContentLength: (await stat(file)).size }));
  }
  async fetch(name: string, to: string) { const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: `backups/${name}` })); await pipeline(r.Body as Readable, createWriteStream(to, { mode: 0o600, flags: "wx" })); }
  async remove(name: string) { await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: `backups/${name}` })); }
  async list() {
    const all: { name: string; size: number }[] = []; let next: string | undefined;
    do { const r = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: "backups/", ContinuationToken: next })); for (const o of r.Contents ?? []) all.push({ name: o.Key!.slice(8), size: o.Size ?? 0 }); next = r.NextContinuationToken; } while (next);
    return all.sort((a, b) => a.name.localeCompare(b.name));
  }
}
