"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { fileClientEmails } from "@/app/(app)/m365-actions";
import { discardDraft } from "@/app/(app)/actions";

export function FileEmailsButton({ messages }: { messages: { id: string; from: string; subject: string; receivedDateTime: string }[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <button
      className="btn"
      disabled={pending}
      title="Log emails from CRM contacts onto their deals"
      onClick={() =>
        start(async () => {
          const n = await fileClientEmails(messages);
          setMsg(`${n} filed`);
        })
      }
    >
      <Sparkles size={14} /> {pending ? "Filing…" : msg ?? "File client emails"}
    </button>
  );
}

export function DiscardDraft({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await discardDraft(id);
          router.push("/inbox?folder=drafts");
        })
      }
    >
      Discard
    </button>
  );
}
