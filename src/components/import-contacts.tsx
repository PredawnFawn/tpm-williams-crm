"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importOutlookContacts } from "@/app/(app)/m365-actions";
import { brand } from "@/lib/brand";

export function ImportContacts({ children, outlook }: { children: React.ReactNode; outlook: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [asLeads, setAsLeads] = useState(brand.modules.clients);
  const file = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function upload(f: File) {
    const body = new FormData();
    body.set("file", f);
    if (asLeads) body.set("asLeads", "on");
    const res = await fetch("/api/import/contacts", { method: "POST", body });
    const json = await res.json();
    setMsg(res.ok ? `${json.added} people and ${json.companiesAdded ?? 0} companies added${json.leads ? `, ${json.leads} put on the pipeline` : ""}. ${json.skipped} skipped (already there or empty).` : json.error);
    router.refresh();
  }

  return (
    <div className="relative">
      <button className="btn" onClick={() => setOpen((v) => !v)}>{children}</button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 rounded-2xl border border-border bg-surface p-4 shadow-2xl">
          <p className="mb-3 text-sm text-muted">Excel (.xlsx) or CSV with columns such as First name, Last name, Email, Job title, Phone, Company, Website, Industry, Country, LinkedIn, Notes. A company with no person is fine too.</p>
          <label className="mb-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={asLeads} onChange={(e) => setAsLeads(e.target.checked)} className="h-4 w-4 accent-rose-500" />
            Put each company on the pipeline as a lead
          </label>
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
