import { Inject, Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { CONFIG, Config } from "./config";
import { MasterKey, open, seal } from "./crypto";
import { Storage } from "./storage";

export interface Place { firm: string; matter: string; doc: string }
type Case = Omit<Place, "doc">;

/** Encrypts each document, and the text read from it, with a key of its own. That key is stored encrypted with the master key. */
@Injectable()
export class Vault {
  private master: MasterKey;
  constructor(private store: Storage, @Inject(CONFIG) c: Config) { this.master = new MasterKey(c.MASTER_KEY, c.MASTER_KEY_PREVIOUS); }
  private where(p: Place) { return `${p.firm}/${p.matter}/${p.doc}`; }
  private key(p: Place, fileKey: string) { return this.master.open(Buffer.from(fileKey, "base64"), this.where(p)); }

  /** Stores the file and returns its encrypted key. */
  async put(p: Place, data: Buffer) {
    const key = randomBytes(32), w = this.where(p);
    await this.store.put(w, seal(key, data, w));
    return this.master.seal(key, w).toString("base64");
  }
  async get(p: Place, fileKey: string) { const w = this.where(p); return open(this.key(p, fileKey), await this.store.get(w), w); }
  remove(p: Place) { return this.store.remove(this.where(p)); }

  sealPage(p: Place, fileKey: string, n: number, text: string) { return seal(this.key(p, fileKey), Buffer.from(text), `${this.where(p)}#${n}`); }
  openPage(p: Place, fileKey: string, n: number, body: Buffer) { return open(this.key(p, fileKey), body, `${this.where(p)}#${n}`).toString("utf8"); }
  sealQuote(p: Place, fileKey: string, id: string, text: string) { return seal(this.key(p, fileKey), Buffer.from(text), `${this.where(p)}#quote/${id}`); }
  openQuote(p: Place, fileKey: string, id: string, body: Buffer) { return open(this.key(p, fileKey), body, `${this.where(p)}#quote/${id}`).toString("utf8"); }

  sealTranslated(p: Place, fileKey: string, id: string, n: number, text: string) { return seal(this.key(p, fileKey), Buffer.from(text), `${this.where(p)}#translation/${id}/${n}`); }
  openTranslated(p: Place, fileKey: string, id: string, n: number, body: Buffer) { return open(this.key(p, fileKey), body, `${this.where(p)}#translation/${id}/${n}`).toString("utf8"); }

  // A format belongs to the firm and to no case. Moved to another firm or another row, it cannot be opened.
  sealFormat(firm: string, id: string, text: string) { return this.master.seal(Buffer.from(text), `${firm}#format/${id}`); }
  openFormat(firm: string, id: string, body: Buffer) { return this.master.open(body, `${firm}#format/${id}`).toString("utf8"); }

  sealKnown(firm: string, id: string, text: string) { return this.master.seal(Buffer.from(text), `${firm}#knowledge/${id}`); }
  openKnown(firm: string, id: string, body: Buffer) { return this.master.open(body, `${firm}#knowledge/${id}`).toString("utf8"); }

  sealTerm(firm: string, id: string, text: string) { return this.master.seal(Buffer.from(text), `${firm}#term/${id}`); }
  openTerm(firm: string, id: string, body: Buffer) { return this.master.open(body, `${firm}#term/${id}`).toString("utf8"); }

  sealResearch(firm: string, id: string, text: string, answer = false) { return this.master.seal(Buffer.from(text), `${firm}#research/${id}${answer ? "/answer" : ""}`); }
  sealDigest(firm: string, id: string, text: string) { return this.master.seal(Buffer.from(text), `${firm}#digest/${id}`); }
  openDigest(firm: string, id: string, body: Buffer) { return this.master.open(body, `${firm}#digest/${id}`).toString("utf8"); }
  openResearch(firm: string, id: string, body: Buffer, answer = false) { return this.master.open(body, `${firm}#research/${id}${answer ? "/answer" : ""}`).toString("utf8"); }

  sealLook(firm: string, id: string, text: string) { return this.master.seal(Buffer.from(text), `${firm}#look/${id}`); }
  openLook(firm: string, id: string, body: Buffer) { return this.master.open(body, `${firm}#look/${id}`).toString("utf8"); }

  /** What the firm prints on its fee notes. */
  sealFees(firm: string, text: string) { return this.master.seal(Buffer.from(text), `${firm}#fees`); }
  openFees(firm: string, body: Buffer) { return this.master.open(body, `${firm}#fees`).toString("utf8"); }

  // What is written about a case has a key of its own, one for each case.
  private caseKey(p: Case, k: string) { return this.master.open(Buffer.from(k, "base64"), `${p.firm}/${p.matter}#notes`); }
  newNotesKey(p: Case) { return this.master.seal(randomBytes(32), `${p.firm}/${p.matter}#notes`).toString("base64"); }
  sealNote(p: Case, k: string, id: string, text: string) { return seal(this.caseKey(p, k), Buffer.from(text), `${p.firm}/${p.matter}#note/${id}`); }
  openNote(p: Case, k: string, id: string, body: Buffer) { return open(this.caseKey(p, k), body, `${p.firm}/${p.matter}#note/${id}`).toString("utf8"); }
}
