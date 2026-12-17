import { Suspense } from "react";
import { passwordLogin } from "./actions";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { KanbanSquare, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import { brand, isGoogle } from "@/lib/brand";

async function ErrorNote({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return error ? <p className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-300" role="alert">{error}</p> : null;
}

export default function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const openStages = brand.stages.filter((x) => x.kind === "open").slice(0, 4);
  const points = [
    { icon: KanbanSquare, title: "One pipeline for the whole team", text: "Every enquiry, proposal and client in one place, always up to date." },
    { icon: Sparkles, title: "An assistant that does the updates", text: "Tell it what happened. It files the notes, moves the deal and drafts the follow-up." },
    { icon: ShieldCheck, title: "You stay in control", text: "Every AI change can be undone, and no email goes out without your tap." },
  ];
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand side: desktop only. On phones the sign-in form is the whole page. */}
      <aside className="relative hidden overflow-hidden border-r border-border bg-surface/30 p-12 lg:flex lg:flex-col xl:p-16">
        <Logo width={150} />
        <div className="my-auto max-w-lg py-8">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">
            {brand.loginHeadline[0]}
            <br />
            <span className="text-rose-400">{brand.loginHeadline[1]}</span>
          </h2>
          <ul className="mt-8 space-y-5">
            {points.map((p) => (
              <li key={p.title} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-background text-rose-300"><p.icon size={18} aria-hidden /></span>
                <span>
                  <span className="block font-medium">{p.title}</span>
                  <span className="mt-0.5 block text-sm leading-6 text-muted">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
          {/* A sketch of the board in the company's own stages. Decorative: no real data. */}
          <div className="mt-10 grid grid-cols-4 gap-3" aria-hidden>
            {openStages.map((st, i) => (
              <div key={st.key} className="rounded-xl border border-border bg-background/70 p-3">
                <p className="truncate text-xs font-medium text-muted">{st.label}</p>
                <div className="mt-3 space-y-2">
                  {Array.from({ length: [3, 2, 2, 1][i] ?? 1 }).map((_, k) => (
                    <div key={k} className="rounded-lg border border-border bg-surface p-2">
                      <div className="h-1.5 w-4/5 rounded-full bg-foreground/25" />
                      <div className="mt-1.5 h-1.5 w-1/2 rounded-full bg-foreground/10" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted">{brand.modules.clients ? "AI operating platform" : "AI-native CRM"} for {brand.name}</p>
      </aside>

      <section className="relative flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <div className="lg:invisible"><Logo width={112} /></div>
          <ThemeToggle />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-2 text-muted">Welcome back to {brand.appName}.</p>

          <div className="mt-8">
            <Suspense><ErrorNote searchParams={searchParams} /></Suspense>
            <a href="/api/auth/login" className="btn flex w-full items-center justify-center gap-3 bg-surface py-3 text-base">
              {isGoogle ? <><GoogleMark /> Continue with Google</> : <><MicrosoftMark /> Continue with Microsoft</>}
            </a>
            <p className="mt-3 text-sm leading-6 text-muted">
              {isGoogle
                ? "Use your Google Workspace account. You'll be asked to allow Gmail and Calendar, so the platform can read and file your email, and send it when you tap Send."
                : `Use your ${brand.name} Outlook / Microsoft 365 work account. You see only your own deals and email unless you are a manager.`}
            </p>

            <div className="my-7 flex items-center gap-3 text-xs text-muted" role="separator">
              <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
            </div>

            <details className="group text-sm">
              <summary className="btn-ghost w-full cursor-pointer list-none justify-center [&::-webkit-details-marker]:hidden">
                <KeyRound size={15} aria-hidden /> Super admin? Sign in with a password
              </summary>
              <form action={passwordLogin} className="mt-4 space-y-3">
                <label className="block">
                  <span className="label">Email</span>
                  <input name="email" type="email" required className="input py-2.5" autoComplete="username" placeholder={brand.emailPlaceholder} />
                </label>
                <label className="block">
                  <span className="label">Password</span>
                  <input name="password" type="password" required className="input py-2.5" autoComplete="current-password" />
                </label>
                <button className="btn-primary w-full py-2.5">Sign in</button>
              </form>
            </details>
          </div>
        </div>
        <p className="text-center text-xs text-muted">Private workspace for {brand.name}. Access is by invitation only.</p>
      </section>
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
