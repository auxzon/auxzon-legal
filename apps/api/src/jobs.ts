import { Inject, Injectable, Optional, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import { Ai, AI, AiDown } from "./ai";
import { audit, Db, Who } from "./db";
import { Plain, Reader } from "./reader";
import { Vault } from "./vault";

interface Job { id: string; firm_id: string; matter_id: string; document_id: string; kind: "extract" | "transcribe"; only_pages: number[] | null; requested_by: string; created_at: Date }
interface Mark { done?: number; total?: number; message?: string; model?: string; tokensIn?: number; tokensOut?: number }
/** AI was turned off, or the person lost access, while the job was running. */
class Stopped extends Plain {}
const AT_ONCE = 2, PAGES_AT_ONCE = 4;

/** Reads documents in the background. Each job runs with the rights of the person who asked for it, checked again as it goes. */
@Injectable()
export class Jobs implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private stop = new AbortController();
  private running = new Set<Promise<void>>();
  private timer?: NodeJS.Timeout;
  constructor(private db: Db, private vault: Vault, private reader: Reader, @Optional() @Inject(AI) private ai: Ai | null) {}

  onApplicationBootstrap() { this.timer = setInterval(() => this.kick(), 5000); this.timer.unref(); this.kick(); }
  async beforeApplicationShutdown() { clearInterval(this.timer); this.stop.abort(); await Promise.allSettled(this.running); }

  /** Call after adding a job, so it starts now and not at the next check. */
  kick() {
    if (this.stop.signal.aborted || this.running.size >= AT_ONCE) return;
    const p = this.next().then((more) => { this.running.delete(p); if (more) this.kick(); }, (e) => { this.running.delete(p); console.error("Background work failed:", e?.message ?? e); });
    this.running.add(p);
    this.kick();
  }
  private async next() {
    const [j] = await this.db.claim<Job>();
    if (j) await this.run(j);
    return !!j;
  }
  private async run(j: Job) {
    const who: Who = { userId: j.requested_by, firmId: j.firm_id, role: "assistant", ip: "" }; // the database looks up the real role itself
    const mark = (status: string, m: Mark = {}) => this.db.as(who, (q) => q("select mark_job($1,$2,$3,$4,$5,$6,$7,$8)", [j.id, status, m.done ?? null, m.total ?? null, m.message ?? null, m.model ?? null, m.tokensIn ?? 0, m.tokensOut ?? 0]));
    const beat = setInterval(() => mark("running").catch(() => {}), 30_000);
    try {
      const message = await (j.kind === "extract" ? this.extract(j, who, mark) : this.transcribe(j, who, mark));
      await mark("done", { message });
    } catch (e: any) {
      if (this.stop.signal.aborted) { await mark("queued"); return; } // the server is restarting: carry on afterwards
      if (e?.code === "42501") e = new Stopped("Stopped: AI is no longer allowed for this paper."); // refused by the database between two checks
      if (!(e instanceof Plain)) console.error("Job failed:", e?.stack ?? e);
      await mark("failed", { message: e instanceof Plain ? e.message : "Something went wrong. Please try again." });
    } finally { clearInterval(beat); }
  }

  private async load(j: Job, who: Who) {
    const [d] = await this.db.as(who, (q) => q("select title, mime, file_key from documents where id = $1 and matter_id = $2", [j.document_id, j.matter_id]));
    if (!d) throw new Plain("The person who asked for this no longer has access.");
    const place = { firm: j.firm_id, matter: j.matter_id, doc: j.document_id };
    return { place, title: d.title as string, mime: d.mime as string, key: d.file_key as string, data: await this.vault.get(place, d.file_key) };
  }

  /** The file's own text. Nothing leaves our servers. */
  private async extract(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const f = await this.load(j, who), pages = await this.reader.text(f.mime, f.data);
    // PostgreSQL has no trouble with these pages one by one, but one statement keeps a half-read document from ever showing.
    await this.db.as(who, (q) => q(`insert into pages (document_id, firm_id, n, body, how) select $1, $2, * from unnest($3::int[], $4::bytea[], $5::page_source[]) on conflict do nothing`,
      [j.document_id, j.firm_id, pages.map((_, i) => i + 1), pages.map((p, i) => this.vault.sealPage(f.place, f.key, i + 1, p.text)), pages.map((p) => p.how)]));
    await mark("running", { done: pages.length, total: pages.length });
    return "";
  }

  /** Sends pictures of the unread pages to the AI service, if this case and this paper allow it. */
  private async transcribe(j: Job, who: Who, mark: (s: string, m?: Mark) => Promise<unknown>) {
    const ai = this.ai; if (!ai) throw new Plain("AI is not set up on this server.");
    const f = await this.load(j, who);
    const allowed = async () => { const [r] = await this.db.as(who, (q) => q("select ai_may_read($1) as ok", [j.document_id])); if (!r.ok) throw new Stopped("Stopped: AI is no longer allowed for this paper."); };
    await allowed();
    // On a retry, pages already read by this job are not sent and paid for again.
    const list = await this.db.as(who, async (q) => {
      const rows = await q<{ n: number }>("select n from pages where document_id = $1 and (($2::int[] is null and how in ('scan', 'font')) or (n = any($2) and updated_at < $3)) order by n", [j.document_id, j.only_pages, j.created_at]);
      if (rows.length) await audit(q, who, "ai.pages_sent", { matterId: j.matter_id, entityId: j.document_id, detail: { title: f.title, pages: rows.map((r) => r.n), model: ai.model } });
      return rows.map((r) => r.n);
    });
    const missed: number[] = [], left = [...list]; let done = 0, down: unknown;
    await mark("running", { done, total: list.length });
    const worker = async () => {
      for (let n; !down && (n = left.shift());) try {
        await allowed(); this.stop.signal.throwIfAborted();
        const r = await ai.transcribe(await this.reader.picture(f.mime, f.data, n), this.stop.signal);
        if (r.text === null) missed.push(n);
        else {
          const text = r.text === "[blank page]" ? "" : r.text, body = this.vault.sealPage(f.place, f.key, n, text);
          // A person's correction made in the meantime is kept.
          await this.db.as(who, (q) => q("update pages set body = $3, how = 'ai', updated_at = now() where document_id = $1 and n = $2 and (how in ('scan', 'font') or (n = any($4) and updated_at < $5))", [j.document_id, n, body, j.only_pages, j.created_at]));
        }
        await mark("running", { done: ++done, model: r.model, tokensIn: r.tokensIn, tokensOut: r.tokensOut });
      } catch (e) {
        if (this.stop.signal.aborted || e instanceof AiDown || e instanceof Stopped || !(e instanceof Plain)) { down ??= e; return; }
        missed.push(n); await mark("running", { done: ++done }); // this page's picture could not be made
      }
    };
    await Promise.all(Array.from({ length: PAGES_AT_ONCE }, worker));
    if (down) throw down;
    missed.sort((a, b) => a - b);
    return missed.length ? `Could not read page${missed.length > 1 ? "s" : ""} ${missed.join(", ")}.` : "";
  }
}
