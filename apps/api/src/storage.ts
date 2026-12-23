import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Inject, Injectable } from "@nestjs/common";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { CONFIG, Config } from "./config";

/** Holds encrypted bytes only. Keys are built from UUIDs, never from file names. */
@Injectable()
export class Storage {
  private s3?: S3Client;
  constructor(@Inject(CONFIG) private c: Config) {
    if (c.STORAGE === "s3") this.s3 = new S3Client({
      region: c.S3_REGION, endpoint: c.S3_ENDPOINT, forcePathStyle: !!c.S3_ENDPOINT,
      // Without keys in the settings, the SDK uses the server's own cloud identity.
      ...(c.S3_ACCESS_KEY_ID && c.S3_SECRET_ACCESS_KEY ? { credentials: { accessKeyId: c.S3_ACCESS_KEY_ID, secretAccessKey: c.S3_SECRET_ACCESS_KEY } } : {}),
    });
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
