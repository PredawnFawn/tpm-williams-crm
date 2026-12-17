"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";

export function UndoButton({ changeId }: { changeId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      className="btn-ghost shrink-0 text-xs"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await fetch("/api/ai/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changeId }) });
          router.refresh();
        })
      }
    >
      <Undo2 size={13} /> Undo
    </button>
  );
}
