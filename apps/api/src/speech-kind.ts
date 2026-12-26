/** What the app needs from a speech service. None is connected yet. `cost` is in millionths of a dollar and counts against the firm's AI allowance. */
export interface Speech { name: string; listen(audio: Buffer, mime: string, lang: "ml" | "en", signal: AbortSignal): Promise<{ text: string; cost: number }> }
export const SPEECH = Symbol("speech");
