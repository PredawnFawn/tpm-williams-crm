"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, Upload } from "lucide-react";
import { uploadDealFile } from "@/app/(app)/m365-actions";
import { toggleTask, snoozeTask, deleteTask } from "@/app/(app)/actions";

export function SubmitButton({ children, className = "btn-primary" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending}>
      {pending && <Loader2 size={14} className="animate-spin" />} {children}
    </button>
  );
}

export function FileUpload({ dealId }: { dealId: string }) {
  const [state, action] = useActionState(uploadDealFile, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="dealId" value={dealId} />
      <input type="file" name="file" required className="text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-foreground" />
      <SubmitButton className="btn"><Upload size={14} /> Save to OneDrive</SubmitButton>
      {state.error && <p className="w-full text-sm text-red-300">{state.error}</p>}
      {state.ok && <p className="w-full text-sm text-emerald-300">Saved and linked to this deal.</p>}
    </form>
  );
}

export function TaskCheckbox({ id, done, label }: { id: string; done: boolean; label: string }) {
  const [pending, start] = useTransition();
  const [checked, setChecked] = useState(done);
  return (
    <input
      type="checkbox"
      aria-label={`Mark "${label}" done`}
      checked={checked}
      disabled={pending}
      onChange={(e) => {
        setChecked(e.target.checked);
        start(() => toggleTask(id, e.target.checked));
      }}
      className="mt-1 h-5 w-5 rounded-md accent-rose-500"
    />
  );
}

export function TaskMenu({ id }: { id: string }) {
  const [, start] = useTransition();
  return (
    <details className="relative">
      <summary className="btn-ghost list-none px-2" aria-label="More">•••</summary>
      <div className="absolute right-0 z-20 mt-1 w-44 rounded-xl border border-border bg-surface p-1 shadow-xl">
        <button className="btn-ghost w-full" onClick={() => start(() => snoozeTask(id, 1))}>Snooze 1 day</button>
        <button className="btn-ghost w-full" onClick={() => start(() => snoozeTask(id, 7))}>Snooze 1 week</button>
        <button className="btn-ghost w-full text-red-300" onClick={() => start(() => deleteTask(id))}>Delete</button>
      </div>
    </details>
  );
}
