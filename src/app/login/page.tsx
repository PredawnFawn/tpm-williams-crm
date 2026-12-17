import { Suspense } from "react";
import { passwordLogin } from "./actions";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { brand, isGoogle } from "@/lib/brand";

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
        <span className="h-2 w-2 rounded-full bg-emerald-400" /> {brand.modules.clients ? "AI operating platform" : "AI-native CRM"}
      </p>
      <h1 className="text-center text-5xl font-semibold tracking-tight sm:text-6xl">
        {brand.loginHeadline[0]}
        <br />
        <span className="bg-gradient-to-r from-rose-400 to-red-500 bg-clip-text text-transparent">{brand.loginHeadline[1]}</span>
      </h1>
      <p className="mt-6 max-w-xl text-center text-muted">
        {brand.loginBlurb}
      </p>

      <div className="card mt-10 w-full max-w-md p-6">
        <Suspense><ErrorNote searchParams={searchParams} /></Suspense>
        <a href="/api/auth/login" className="btn-primary flex w-full items-center justify-center gap-3 py-3">
          {isGoogle ? <><GoogleMark /> Continue with Google</> : <><MicrosoftMark /> Continue with your {brand.name} Microsoft account</>}
        </a>
        <p className="mt-4 text-center text-sm text-muted">
          {isGoogle
            ? "Use your Google Workspace account. You'll be asked to allow Gmail and Calendar so the platform can read, file and send your email when you tap Send."
            : "Use your Outlook / Microsoft 365 work account. You see only your own deals and email unless you are a manager."}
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

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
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
