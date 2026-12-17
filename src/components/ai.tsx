"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, Sparkles, Undo2, X, Loader2, Plus } from "lucide-react";

type Change = { id: string; summary: string };
type Result = { prompt: string; reply: string; changes: Change[]; runId: string | null; undone: string[] };

const EVENT = "tpmw-ai-run";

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

export function AiBar({ variant = "bar" }: { variant?: "bar" | "hero" }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState("");
  const [context, setContext] = useState("");
  const [showContext, setShowContext] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  async function run(prompt: string, ctx?: string) {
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
      setText("");
      setContext("");
      setShowContext(false);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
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
          <button aria-label="Close" className="text-muted hover:text-foreground" onClick={() => { setResult(null); setError(null); }}>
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
      className={variant === "hero" ? "card p-2" : "card p-2 shadow-2xl"}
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
        <Sparkles size={18} className="shrink-0 text-rose-300" aria-hidden />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={variant === "hero" ? "Ask or tell me anything" : "Ask or tell your AI"}
          aria-label="Ask or tell your AI"
          className="min-w-0 flex-1 bg-transparent px-2 py-3 text-base outline-none placeholder:text-muted"
        />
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
