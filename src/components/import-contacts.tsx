"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importOutlookContacts } from "@/app/(app)/m365-actions";

export function ImportContacts({ children, outlook }: { children: React.ReactNode; outlook: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function upload(f: File) {
    const body = new FormData();
    body.set("file", f);
    const res = await fetch("/api/import/contacts", { method: "POST", body });
    const json = await res.json();
    setMsg(res.ok ? `${json.added} added, ${json.skipped} skipped (already there or no name).` : json.error);
    router.refresh();
  }

  return (
    <div className="relative">
      <button className="btn" onClick={() => setOpen((v) => !v)}>{children}</button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 rounded-2xl border border-border bg-surface p-4 shadow-2xl">
          <p className="mb-3 text-sm text-muted">Excel (.xlsx) or CSV with columns such as First name, Last name, Email, Job title, Phone, Company, Country.</p>
          <input ref={file} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && start(() => upload(e.target.files![0]))} />
          <button className="btn mb-2 w-full" disabled={pending} onClick={() => file.current?.click()}>Upload Excel or CSV</button>
          {outlook && (
            <button
              className="btn w-full"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  try {
                    const n = await importOutlookContacts();
                    setMsg(`${n} contacts imported from Outlook.`);
                  } catch (e) {
                    setMsg((e as Error).message);
                  }
                })
              }
            >
              Import my Outlook contacts
            </button>
          )}
          {pending && <p className="mt-3 text-sm text-muted">Importing…</p>}
          {msg && <p className="mt-3 text-sm">{msg}</p>}
        </div>
      )}
    </div>
  );
}
