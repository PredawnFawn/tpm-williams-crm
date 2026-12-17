"use client";

import { useOptimistic, useTransition, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2, CalendarDays, Sparkles, ExternalLink } from "lucide-react";
import type { ClientCard } from "@/db/schema";
import { deleteCard, moveCard, updateCard } from "@/app/(app)/clients/actions";

type Column = ClientCard["column"];
const COLUMNS: { key: Column; label: string }[] = [
  { key: "backlog", label: "Backlog" },
  { key: "todo", label: "To do" },
  { key: "doing", label: "Doing" },
  { key: "waiting", label: "Waiting on client" },
  { key: "done", label: "Done" },
];
const KIND: Record<ClientCard["kind"], string> = { task: "Task", deliverable: "Deliverable", content: "Content", meeting: "Meeting" };

/** A Trello-style board: drag cards between columns, or use the arrows. Click a card to edit it. */
export function ClientBoard({ cards, today }: { cards: ClientCard[]; today: string }) {
  const [, start] = useTransition();
  const [optimistic, move] = useOptimistic(cards, (state, m: { id: string; column: Column }) => state.map((c) => (c.id === m.id ? { ...c, column: m.column } : c)));
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Column | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  function go(id: string, column: Column) {
    start(async () => {
      move({ id, column });
      await moveCard(id, column);
    });
  }

  return (
    <div className="grid gap-3 overflow-x-auto pb-2 lg:grid-cols-5">
      {COLUMNS.map((col, ci) => {
        const list = optimistic.filter((c) => c.column === col.key).sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.position - b.position);
        return (
          <section
            key={col.key}
            aria-label={col.label}
            onDragOver={(e) => { e.preventDefault(); setOver(col.key); }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); if (dragging) go(dragging, col.key); setDragging(null); }}
            className={`min-h-48 min-w-56 rounded-2xl border p-3 transition-colors ${over === col.key ? "border-accent bg-surface-2/60" : "border-border bg-surface/50"}`}
          >
            <h3 className="mb-3 flex items-center justify-between px-1 text-sm font-medium">
              {col.label} <span className="text-muted">{list.length}</span>
            </h3>
            <ul className="space-y-2">
              {list.map((c) => {
                const late = c.dueDate && c.dueDate < today && c.column !== "done";
                return (
                  <li
                    key={c.id}
                    draggable
                    onDragStart={() => setDragging(c.id)}
                    onDragEnd={() => setDragging(null)}
                    className={`card cursor-grab p-3 active:cursor-grabbing ${dragging === c.id ? "opacity-50" : ""}`}
                  >
                    <button className="block w-full text-left" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
                      <p className={`text-sm leading-5 ${c.column === "done" ? "text-muted line-through" : ""}`}>{c.title}</p>
                      <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span>{KIND[c.kind]}</span>
                        {c.dueDate && (
                          <span className={`flex items-center gap-1 ${late ? "text-rose-300" : ""}`}>
                            <CalendarDays size={12} /> {new Date(`${c.dueDate}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}{late ? " · late" : ""}
                          </span>
                        )}
                        {c.createdBy === "ai" && <Sparkles size={12} className="text-rose-300" aria-label="Added by AI" />}
                      </p>
                    </button>
                    {open === c.id && (
                      <form action={updateCard.bind(null, c.id)} className="mt-3 space-y-2 border-t border-border pt-3">
                        <input name="title" defaultValue={c.title} aria-label="Title" className="input" />
                        <textarea name="description" defaultValue={c.description ?? ""} placeholder="Notes" aria-label="Notes" rows={3} className="input" />
                        <input name="dueDate" type="date" defaultValue={c.dueDate ?? ""} aria-label="Due date" className="input" />
                        <input name="link" defaultValue={c.link ?? ""} placeholder="Link (Drive, Gmail thread…)" aria-label="Link" className="input" />
                        <div className="flex items-center justify-between">
                          <button className="btn py-1.5">Save</button>
                          <div className="flex items-center gap-1">
                            {c.link && <a href={c.link} target="_blank" rel="noreferrer" className="btn-ghost px-2" aria-label="Open link"><ExternalLink size={14} /></a>}
                            <button type="button" className="btn-ghost px-2 text-red-300" aria-label="Delete card" onClick={() => start(() => deleteCard(c.id))}><Trash2 size={14} /></button>
                          </div>
                        </div>
                      </form>
                    )}
                    <div className="mt-2 flex justify-between">
                      <button className="btn-ghost px-1.5 py-1 disabled:opacity-30" disabled={ci === 0} aria-label={`Move to ${COLUMNS[ci - 1]?.label}`} onClick={() => go(c.id, COLUMNS[ci - 1].key)}><ChevronLeft size={14} /></button>
                      <button className="btn-ghost px-1.5 py-1 disabled:opacity-30" disabled={ci === COLUMNS.length - 1} aria-label={`Move to ${COLUMNS[ci + 1]?.label}`} onClick={() => go(c.id, COLUMNS[ci + 1].key)}><ChevronRight size={14} /></button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
