"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { brand } from "@/lib/brand";
import { ArrowRight, Sparkles, Undo2, X, Loader2, Plus, Mic, Square, Volume2, VolumeX } from "lucide-react";

// Voice uses what the browser already has (Chrome, Edge, Safari): speech recognition to dictate,
// speech synthesis to read answers back. No audio leaves through this app's own servers.
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start(): void; stop(): void; abort(): void;
};
function recognitionCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}
const SPEAK_KEY = "tpmw-ai-speak";
function speak(text: string) {
  if (typeof window === "undefined" || !window.speechSynthesis || !text) return;
  window.speechSynthesis.cancel();
  // Long answers are cut at a sentence so the voice does not run for minutes.
  const short = text.length > 900 ? text.slice(0, 900).replace(/[^.!?]*$/, "") || text.slice(0, 900) : text;
  const u = new SpeechSynthesisUtterance(short.replace(/[*_#`]/g, ""));
  u.lang = "en-GB";
  window.speechSynthesis.speak(u);
}
function stopSpeaking() {
  if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
}

type Change = { id: string; summary: string };
type Result = { prompt: string; reply: string; changes: Change[]; runId: string | null; undone: string[] };

const EVENT = "tpmw-ai-run";

/**
 * Without an Anthropic API key the CRM hands the request to the Claude app instead (covered by the
 * person's Claude subscription). Claude then works in the CRM through its connector (Admin → Claude connection).
 */
export function openInClaude(prompt: string, context?: string) {
  let q = `Using my ${brand.appName} connector: ${prompt.trim()}`;
  if (context) q += `\n\nContext:\n${context}`;
  window.open(`https://claude.ai/new?q=${encodeURIComponent(q.slice(0, 6000))}`, "_blank", "noopener");
}

/** Ask the assistant from anywhere: `askAi("Review my pipeline")`. */
export function askAi(prompt: string, context?: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { prompt, context } }));
}

export function AiActions({ actions }: { actions: { label: string; prompt: string }[] }) {
  return (
    <div className="card flex flex-wrap items-center gap-3 px-5 py-4">
      <span className="flex items-center gap-1.5 text-sm font-medium text-rose-300">
        <Sparkles size={15} /> Your AI can
      </span>
      {actions.map((a) => (
        <button key={a.label} className="chip font-medium" onClick={() => askAi(a.prompt)}>
          {a.label}
        </button>
      ))}
    </div>
  );
}

export function AiButton({ prompt, label, className = "btn" }: { prompt: string; label: string; className?: string }) {
  return (
    <button className={className} onClick={() => askAi(prompt)}>
      <Sparkles size={14} /> {label}
    </button>
  );
}

export function AiBar({ variant = "bar", apiOn = true }: { variant?: "bar" | "hero"; apiOn?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState("");
  const [context, setContext] = useState("");
  const [showContext, setShowContext] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [canListen, setCanListen] = useState(false);
  const [listening, setListening] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const heardRef = useRef("");
  const readAloudRef = useRef(false);

  useEffect(() => {
    // Known only in the browser, so it is set after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCanListen(!!recognitionCtor());
    const on = localStorage.getItem(SPEAK_KEY) === "1";
    readAloudRef.current = on;
    setReadAloud(on);
    return () => { recRef.current?.abort(); stopSpeaking(); };
  }, []);

  function toggleReadAloud() {
    const on = !readAloudRef.current;
    readAloudRef.current = on;
    setReadAloud(on);
    localStorage.setItem(SPEAK_KEY, on ? "1" : "0");
    if (!on) stopSpeaking();
  }

  function toggleMic() {
    if (listening) { recRef.current?.stop(); return; }
    const Ctor = recognitionCtor();
    if (!Ctor || busyRef.current) return;
    stopSpeaking();
    const rec = new Ctor();
    rec.lang = "en-GB";
    rec.interimResults = true;
    rec.continuous = false;
    heardRef.current = "";
    rec.onresult = (e) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      heardRef.current = t;
      setText(t);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("The microphone is blocked. Allow it for this site in your browser, then try again.");
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      const said = heardRef.current.trim();
      // Speaking is a full turn: send what was heard and answer out loud.
      if (said) run(said, undefined, true);
    };
    recRef.current = rec;
    setError(null);
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }

  async function run(prompt: string, ctx?: string, spoken = false) {
    if (!prompt.trim() || busyRef.current) return;
    // Pages can expose what is on screen (for example the open email) as context.
    if (!ctx) {
      const el = document.getElementById("ai-page-context");
      if (el?.textContent) {
        try {
          ctx = JSON.parse(el.textContent);
        } catch {}
      }
    }
    if (!apiOn) {
      openInClaude(prompt, typeof ctx === "string" ? ctx : ctx ? JSON.stringify(ctx) : undefined);
      setText("");
      setContext("");
      setShowContext(false);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, context: ctx || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "The assistant could not finish.");
      setResult({ prompt, reply: json.reply, changes: json.changes, runId: json.runId, undone: [] });
      if (spoken || readAloudRef.current) speak(json.reply || "Done.");
      setText("");
      setContext("");
      setShowContext(false);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      if (spoken) speak((e as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // Home and Assistant have their own large box; the floating bar stays out of the way there.
  const inactive = variant === "bar" && (pathname === "/" || pathname === "/assistant");

  useEffect(() => {
    if (inactive) return;
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail as { prompt: string; context?: string };
      run(d.prompt, d.context);
    };
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inactive]);

  async function undo(body: { changeId?: string; runId?: string }) {
    const res = await fetch("/api/ai/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok && result) {
      setResult({ ...result, undone: body.runId ? result.changes.map((c) => c.id) : [...result.undone, body.changeId!] });
      router.refresh();
    }
  }

  const panel = (busy || result || error) && (
    <div className="card mb-3 max-h-[50vh] overflow-y-auto p-5 shadow-2xl">
      <div className="mb-2 flex items-start justify-between gap-4">
        <p className="text-sm text-muted">{busy ? "Working on it…" : result?.prompt}</p>
        {!busy && (
          <button aria-label="Close" className="text-muted hover:text-foreground" onClick={() => { stopSpeaking(); setResult(null); setError(null); }}>
            <X size={16} />
          </button>
        )}
      </div>
      {busy && <Loader2 className="animate-spin text-rose-300" size={20} />}
      {error && <p className="text-sm text-red-300">{error}</p>}
      {result && (
        <>
          <p className="whitespace-pre-wrap text-sm leading-6">{result.reply || "Done."}</p>
          {result.changes.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-muted">{result.changes.length} change{result.changes.length > 1 ? "s" : ""} saved</span>
                {result.runId && result.undone.length < result.changes.length && (
                  <button className="btn-ghost text-xs" onClick={() => undo({ runId: result.runId! })}>
                    <Undo2 size={13} /> Undo all
                  </button>
                )}
              </div>
              <ul className="space-y-1">
                {result.changes.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className={result.undone.includes(c.id) ? "text-muted line-through" : ""}>{c.summary}</span>
                    {!result.undone.includes(c.id) && (
                      <button className="btn-ghost shrink-0 text-xs" onClick={() => undo({ changeId: c.id })}>
                        <Undo2 size={13} /> Undo
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );

  const form = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(text, context);
      }}
      className={variant === "hero" ? "rounded-2xl border border-border bg-background p-1.5" : "card p-2 shadow-2xl"}
    >
      {showContext && (
        <textarea
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder="Paste a call transcript, meeting notes or an email thread"
          className="input mb-2 h-32 resize-y"
        />
      )}
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Paste a transcript" title="Paste a transcript" className="btn-ghost" onClick={() => setShowContext((v) => !v)}>
          <Plus size={18} />
        </button>
        <Sparkles size={18} className="hidden shrink-0 text-rose-300 sm:block" aria-hidden />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={listening ? "Listening…" : !apiOn ? (variant === "hero" ? "Ask Claude" : "Ask Claude (opens your Claude app)") : variant === "hero" ? "Ask or tell me anything" : "Ask or tell your AI"}
          aria-label="Ask or tell your AI"
          className="min-w-0 flex-1 bg-transparent px-2 py-3 text-base outline-none placeholder:text-muted"
        />
        <button type="button" onClick={toggleReadAloud} aria-pressed={readAloud} aria-label={readAloud ? "Stop reading answers aloud" : "Read answers aloud"} title={readAloud ? "Reading answers aloud. Click to turn off." : "Read answers aloud"} className={`btn-ghost hidden sm:inline-flex ${readAloud ? "text-rose-300" : ""}`}>
          {readAloud ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
        {canListen && (
          <button type="button" onClick={toggleMic} disabled={busy} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak to your AI"} title={listening ? "Stop listening" : "Speak to your AI"} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border disabled:opacity-40 ${listening ? "animate-pulse bg-rose-600 text-white" : "hover:bg-white/5"}`}>
            {listening ? <Square size={16} /> : <Mic size={18} />}
          </button>
        )}
        <button aria-label="Send" disabled={busy || !text.trim()} className="flex h-11 w-11 items-center justify-center rounded-xl bg-foreground text-background disabled:opacity-40">
          {busy ? <Loader2 size={18} className="animate-spin" /> : <ArrowRight size={18} />}
        </button>
      </div>
    </form>
  );

  if (inactive) return null;
  if (variant === "hero") {
    return (
      <div className="w-full">
        {form}
        <div className="mt-3">{panel}</div>
      </div>
    );
  }
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center pl-[84px] pr-4">
      <div className="pointer-events-auto w-full max-w-3xl">
        {panel}
        {form}
      </div>
    </div>
  );
}
