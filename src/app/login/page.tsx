import { Suspense } from "react";
import { passwordLogin } from "./actions";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

async function ErrorNote({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return error ? <p className="mb-4 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300" role="alert">{error}</p> : null;
}

export default function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-6">
      <div className="absolute left-8 top-8"><Logo width={150} /></div>
      <div className="absolute right-8 top-8"><ThemeToggle /></div>
      <div className="orb mb-10" aria-hidden />
      <p className="mb-4 flex items-center gap-2 text-sm text-muted">
        <span className="h-2 w-2 rounded-full bg-emerald-400" /> AI-native CRM
      </p>
      <h1 className="text-center text-5xl font-semibold tracking-tight sm:text-6xl">
        Tell it what happened.
        <br />
        <span className="bg-gradient-to-r from-rose-400 to-red-500 bg-clip-text text-transparent">It moves the deal.</span>
      </h1>
      <p className="mt-6 max-w-xl text-center text-muted">
        Your pipeline, run by an AI that does the updates itself. Every change can be undone, and no email goes out
        without your tap.
      </p>

      <div className="card mt-10 w-full max-w-md p-6">
        <Suspense><ErrorNote searchParams={searchParams} /></Suspense>
        <a href="/api/auth/login" className="btn-primary flex w-full items-center justify-center gap-3 py-3">
          <MicrosoftMark /> Continue with your TPM Williams Microsoft account
        </a>
        <p className="mt-4 text-center text-sm text-muted">
          Use your Outlook / Microsoft 365 work account. You see only your own deals and email unless you are a manager.
        </p>
        <details className="mt-6 text-sm">
          <summary className="cursor-pointer text-center text-muted underline">Super admin? Sign in with a password</summary>
          <form action={passwordLogin} className="mt-4 space-y-3">
            <label className="block">
              <span className="label">Email</span>
              <input name="email" type="email" required className="input" autoComplete="username" />
            </label>
            <label className="block">
              <span className="label">Password</span>
              <input name="password" type="password" required className="input" autoComplete="current-password" />
            </label>
            <button className="btn w-full">Sign in</button>
          </form>
        </details>
      </div>
    </main>
  );
}

function MicrosoftMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden>
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}
