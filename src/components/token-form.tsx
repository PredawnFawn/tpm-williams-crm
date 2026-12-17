"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createToken } from "@/app/(app)/admin/actions";

export function TokenForm({ mcpUrl }: { mcpUrl: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div>
      <form
        className="flex flex-wrap gap-2"
        action={(f) =>
          start(async () => {
            setToken(await createToken(f));
            router.refresh();
          })
        }
      >
        <input name="name" placeholder="Token name, e.g. Claude desktop" aria-label="Token name" className="input max-w-xs" />
        <button className="btn" disabled={pending}>Create my token</button>
      </form>
      {token && (
        <div className="mt-3 rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-medium">Copy this token now. It is shown only once.</p>
          <code className="mt-2 block break-all rounded-lg bg-background p-3">{token}</code>
          <p className="mt-3 text-muted">In Claude, add a custom connector with this address and send the token as a Bearer authorization header:</p>
          <code className="mt-2 block break-all rounded-lg bg-background p-3">{mcpUrl}</code>
        </div>
      )}
    </div>
  );
}
