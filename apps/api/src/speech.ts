import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, Inject, NotFoundException, Optional, Param, Post, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, Db, Q } from "./db";
import { id, Me, parse, Roles, Session } from "./http";
import { Few } from "./matters";
import { ENDED } from "./plans";
import { Plain } from "./reader";
import { Speech, SPEECH } from "./speech-kind";
import { spend } from "./usage";

/** By what is in the file, not by what the browser says. */
const sound = (b: Buffer) => (b.length < 100 ? null : b.readUInt32BE(0) === 0x1a45dfa3 ? "audio/webm" : b.toString("latin1", 4, 8) === "ftyp" ? "audio/mp4" : b.toString("latin1", 0, 4) === "OggS" ? "audio/ogg" : null);

/** Turns speech into text for a box on the screen. The recording is passed on and forgotten: it is never stored, and nor is the text until the person saves it. */
@Controller("matters/:id/dictation")
export class DictationController {
  constructor(private db: Db, @Optional() @Inject(SPEECH) private speech: Speech | null) {}
  private async may(q: Q, m: string) {
    if (!this.speech) throw new BadRequestException("Dictation is not set up on this server.");
    const [c] = await q("select status, ai_allowed, plan_open() as paid, ctx_support() as support from matters where id = $1", [id(m)]); if (!c || c.support) throw new NotFoundException("Not found.");
    if (!c.ai_allowed) throw new ForbiddenException("AI is turned off for this case, and dictation uses it. Type the text."); if (c.status !== "open") throw new BadRequestException("This case is closed. Reopen it first.");
    if (!c.paid) throw new ForbiddenException(ENDED); await spend(q);
  }
  /** Asked before anyone speaks, so that nobody speaks for nothing. */
  @Roles("partner", "senior", "junior") @Get()
  ready(@Me() me: Session, @Param("id") m: string) { return this.db.as(me, async (q) => { await this.may(q, m); return {}; }); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Roles("partner", "senior", "junior") @Post() @HttpCode(200) @UseInterceptors(Few, FileInterceptor("audio", { limits: { fileSize: 12 * 1024 * 1024, files: 1 } }))
  async write(@Me() me: Session, @Param("id") m: string, @Body() body: unknown, @UploadedFile() f?: Express.Multer.File) {
    const { lang } = parse(z.object({ lang: z.enum(["ml", "en"]) }), body), speech = this.speech!; if (!f) throw new BadRequestException("Nothing was recorded.");
    const mime = sound(f.buffer); if (!mime) throw new BadRequestException("This recording could not be used. Try again.");
    await this.db.as(me, async (q) => {
      await this.may(q, m);
      await audit(q, me, "ai.speech_sent", { matterId: m, detail: { model: speech.name } }); // before it goes, so that no sending is without an entry
    });
    let r; try { r = await speech.listen(f.buffer, mime, lang, AbortSignal.timeout(120_000)); }
    catch (e: any) { if (e instanceof Plain) throw new BadRequestException(e.message); console.error("Dictation failed:", e?.name ?? "unknown"); throw new HttpException("The speech service did not answer. Try again.", 502); }
    await this.db.as(me, (q) => q("select ai_used($1,'dictate',$2,0,0,$3)", [randomUUID(), speech.name, Math.max(0, Math.ceil(r.cost))]));
    const text = r.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, 20_000); if (!text) throw new BadRequestException("No words were heard. Try again, closer to the microphone.");
    return { text };
  }
}
