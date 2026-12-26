"use client";
import { Mic, RotateCcw, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, Badge, Problem, useMe } from "./ui";

const MOST = 5 * 60, KINDS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const refused: Record<string, string> = { NotAllowedError: "The microphone is blocked for this site. Allow it in your browser’s settings, then try again.", NotFoundError: "No microphone was found on this device.", NotReadableError: "Another app is using the microphone. Close it, then try again." };
/** Speaks into the text box right before it. The recording goes to the server, which passes it on and keeps nothing. */
export function Dictate({ id }: { id: string }) {
  const me = useMe(), root = useRef<HTMLDivElement>(null), rec = useRef<MediaRecorder | null>(null), gone = useRef(false), [lang, setLang] = useState("ml"), [at, setAt] = useState<"idle" | "asking" | "on" | "writing">("idle"), [secs, setSecs] = useState(0), [error, setError] = useState(""), [kept, setKept] = useState<Blob | null>(null), [came, setCame] = useState(false), usable = me.dictation && !me.supportUntil && ["partner", "senior", "junior"].includes(me.role);
  const off = () => rec.current?.stream.getTracks().forEach((t) => t.stop());
  useEffect(() => { gone.current = false; return () => { gone.current = true; if (rec.current?.state === "recording") rec.current.stop(); off(); }; }, []);
  useEffect(() => { if (at !== "on") return; const t = setInterval(() => setSecs((s) => s + 1), 1000); return () => clearInterval(t); }, [at]);
  useEffect(() => { if (secs >= MOST && rec.current?.state === "recording") rec.current.stop(); }, [secs]);
  if (!usable) return null;
  const send = async (b: Blob) => {
    setAt("writing"); setError(""); const f = new FormData(); f.set("lang", lang); f.set("audio", b, "speech");
    try {
      const { text } = await api<{ text: string }>(`/matters/${id}/dictation`, "POST", f), box = root.current?.previousElementSibling?.querySelector("textarea"); if (gone.current || !box) return;
      const was = box.value, end = was.length ? box.selectionEnd : 0, a = was.slice(0, end), z = was.slice(end), all = a + (a && !/\s$/.test(a) ? " " : "") + text + (z && !/^\s/.test(z) ? " " : "") + z;
      if (box.maxLength > 0 && all.length > box.maxLength) { setKept(b); setError("There is no room for this text in the box. Shorten what is there, then try again."); return; }
      // The way React hears of it, whether the page keeps the text or the box does.
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, all); box.dispatchEvent(new Event("input", { bubbles: true })); setKept(null); setCame(true); box.focus();
    } catch (e: any) { setKept(b); setError(e.message); } finally { if (!gone.current) setAt("idle"); }
  };
  const start = async () => {
    setError(""); setKept(null); setCame(false); setAt("asking");
    try {
      await api(`/matters/${id}/dictation`); // before anyone speaks for nothing
      const mimeType = typeof MediaRecorder === "undefined" ? undefined : KINDS.find((k) => MediaRecorder.isTypeSupported(k)); if (!mimeType || !navigator.mediaDevices) throw new Error("This browser cannot record. Type the text, or use a newer browser.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); if (gone.current) return stream.getTracks().forEach((t) => t.stop());
      const r = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 }), parts: Blob[] = []; rec.current = r;
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; r.onstop = () => { off(); if (!gone.current) void send(new Blob(parts, { type: mimeType.split(";")[0] })); };
      r.start(); setSecs(0); setAt("on");
    } catch (e: any) { setAt("idle"); setError(refused[e.name] ?? e.message); }
  };
  return <div className="dictate" ref={root}>
    <div>{at === "on" ? <button type="button" className="danger" onClick={() => rec.current?.stop()}><Square size={14} fill="currentColor" />Stop</button> : <button type="button" disabled={at !== "idle"} onClick={start}><Mic size={16} />{at === "writing" ? "Writing…" : "Dictate"}</button>}
      <select aria-label="Language you speak" value={lang} disabled={at !== "idle"} onChange={(e) => setLang(e.target.value)}><option value="ml">Malayalam</option><option value="en">English</option></select>
      {at === "on" && <span role="timer"><Badge tone="bad">Recording {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</Badge></span>}
      {kept && at === "idle" && <button type="button" onClick={() => send(kept)}><RotateCcw size={15} />Send again</button>}</div>
    {error && <Problem>{error}</Problem>}
    <small role="status">{came ? "Read what was written. Names, figures and dates are often heard wrongly." : at === "on" ? `Stops by itself after ${MOST / 60} minutes.` : "Your voice goes to an outside speech service. The recording is not kept here."}</small>
  </div>;
}
