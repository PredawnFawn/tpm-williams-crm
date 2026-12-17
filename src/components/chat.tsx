"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Loader2, Sparkles, Undo2, RotateCcw, Paperclip } from "lucide-react";
import { openInClaude } from "@/components/ai";

type Change = { id: string; summary: string };
type Msg = { role: "user" | "assistant"; content: string; changes?: Change[]; runId?: string | null; undone?: string[]; error?: boolean };

const STORE = "crm-chat-v1";

/**
 * A real conversation with the assistant: it remembers the last turns, can research the web,
 * and every change it makes is listed under its reply with an Undo button.
 */
export function Chat({ suggestions, firstName, apiOn = true }: { suggestions: { label: string; prompt: string }[]; firstName: string; apiOn?: boolean }) {
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [context, setContext] = useState("");
  const [showContext, setShowContext] = useState(false);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORE);
      // Restoring the browser's saved chat once, after the first render, so server and client markup match.
      if (saved) setMsgs(JSON.parse(saved));
    } catch {}
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-40)));
    } catch {}
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs]);
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => {
      clearInterval(t);
      setElapsed(0);
    };
  }, [busy]);

  async function send(prompt: string) {
    if (!prompt.trim() || busy) return;
    if (!apiOn) {
      openInClaude(prompt, context || undefined);
      setText("");
      setContext("");
      setShowContext(false);
      return;
    }
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
    setMsgs((m) => [...m, { role: "user", content: prompt }]);
    setText("");
    setBusy(true);
    const ctx = context;
    setContext("");
    setShowContext(false);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, context: ctx || undefined, history }),
      });
      const json = await res.json().catch(() => ({ error: "The assistant took too long to answer. Try a smaller request." }));
      if (!res.ok) throw new Error(json.error || "The assistant could not finish.");
      setMsgs((m) => [...m, { role: "assistant", content: json.reply || "Done.", changes: json.changes, runId: json.runId, undone: [] }]);
      if (json.changes?.length) router.refresh();
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  async function undo(i: number, body: { changeId?: string; runId?: string }) {
    const res = await fetch("/api/ai/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return;
    setMsgs((all) => all.map((m, j) => (j !== i ? m : { ...m, undone: body.runId ? (m.changes ?? []).map((c) => c.id) : [...(m.undone ?? []), body.changeId!] })));
    router.refresh();
  }

  return (
    <div className="flex min-h-[calc(100vh-8rem)] flex-col">
      <div className="flex-1 space-y-5 pb-6">
        {msgs.length === 0 && (
          <div className="pt-10 text-center">
            <Sparkles className="mx-auto text-rose-300" size={28} aria-hidden />
            <h1 className="mt-4 text-3xl font-semibold tracking-tight">What should we work on, {firstName}?</h1>
            <p className="mx-auto mt-2 max-w-xl text-muted">
              I can research companies on the web, add leads, write outreach in your voice, plan client work and draft content with visuals. Every change can be undone.
            </p>
            <div className="mx-auto mt-6 flex max-w-2xl flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <button key={s.label} className="chip" onClick={() => send(s.prompt)}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-surface-2 px-4 py-2.5 text-sm leading-6">{m.content}</p>
            </div>
          ) : (
            <div key={i} className="flex gap-3">
              <Sparkles size={16} className="mt-1 shrink-0 text-rose-300" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className={`whitespace-pre-wrap text-sm leading-6 ${m.error ? "text-red-300" : ""}`}>{m.content}</p>
                {m.changes && m.changes.length > 0 && (
                  <div className="mt-3 rounded-xl border border-border p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium text-muted">{m.changes.length} change{m.changes.length > 1 ? "s" : ""} saved</span>
                      {m.runId && (m.undone?.length ?? 0) < m.changes.length && (
                        <button className="btn-ghost text-xs" onClick={() => undo(i, { runId: m.runId! })}>
                          <Undo2 size={13} /> Undo all
                        </button>
                      )}
                    </div>
                    <ul className="max-h-60 space-y-1 overflow-y-auto">
                      {m.changes.map((c) => (
                        <li key={c.id} className="flex items-center justify-between gap-3 text-sm">
                          <span className={m.undone?.includes(c.id) ? "text-muted line-through" : ""}>{c.summary}</span>
                          {!m.undone?.includes(c.id) && (
                            <button className="btn-ghost shrink-0 text-xs" onClick={() => undo(i, { changeId: c.id })}>
                              <Undo2 size={13} /> Undo
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ),
        )}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted" role="status">
            <Loader2 size={16} className="animate-spin text-rose-300" /> Working on it{elapsed > 8 ? ` · ${elapsed}s (research can take a minute or two)` : "…"}
          </p>
        )}
        <div ref={end} />
      </div>

      <form
        className="card sticky bottom-4 p-2 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        {showContext && (
          <textarea value={context} onChange={(e) => setContext(e.target.value)} placeholder="Paste a transcript, notes, an email thread or a list of leads" aria-label="Pasted material" className="input mb-2 h-32 resize-y" />
        )}
        <div className="flex items-end gap-2">
          <button type="button" className="btn-ghost" aria-label="Paste material" title="Paste a transcript, notes or a list" onClick={() => setShowContext((v) => !v)}>
            <Paperclip size={18} />
          </button>
          <textarea
            ref={input}
            value={text}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
            placeholder="Message your AI"
            aria-label="Message your AI"
            className="max-h-48 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2 py-3 text-base outline-none placeholder:text-muted"
          />
          {msgs.length > 0 && (
            <button type="button" className="btn-ghost" aria-label="New chat" title="New chat" disabled={busy} onClick={() => setMsgs([])}>
              <RotateCcw size={16} />
            </button>
          )}
          <button aria-label="Send" disabled={busy || !text.trim()} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-foreground text-background disabled:opacity-40">
            {busy ? <Loader2 size={18} className="animate-spin" /> : <ArrowUp size={18} />}
          </button>
        </div>
      </form>
    </div>
  );
}
