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
          <p className="mt-3 font-medium">Connect it to your Claude app (uses your Claude subscription, no extra cost):</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
            <li>In Claude, open Settings, then Connectors, then Add custom connector.</li>
            <li>Name it after this platform and paste the address below as the URL. Leave the advanced fields empty.</li>
            <li>Click Add. In a new chat, turn the connector on and ask Claude to work in your CRM.</li>
          </ol>
          <code className="mt-2 block break-all rounded-lg bg-background p-3">{`${mcpUrl}?key=${token}`}</code>
          <p className="mt-2 text-muted">Treat this address like a password. Revoke the token below if it ever leaks. Claude Desktop or Claude Code can instead use {mcpUrl} with the token as a Bearer header.</p>
        </div>
      )}
    </div>
  );
}
