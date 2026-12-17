"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Sparkles, Search, Home, Columns3, List, Users, Building2, Mail, CheckSquare,
  Banknote, FileText, TrendingUp, BarChart3, Bell, Shield, LogOut, Briefcase, Megaphone, Brain,
} from "lucide-react";
import { brand } from "@/lib/brand";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";

const groups = [
  ...(brand.modules.clients
    ? [[
        { href: "/clients", label: "Clients", icon: Briefcase },
        ...(brand.modules.content ? [{ href: "/content", label: "Content", icon: Megaphone }] : []),
      ]]
    : []),
  [
    { href: "/", label: "Home", icon: Home },
    { href: "/pipeline", label: "Pipeline", icon: Columns3 },
    { href: "/deals", label: "Deals", icon: List },
    { href: "/contacts", label: "Contacts", icon: Users },
    { href: "/companies", label: "Companies", icon: Building2 },
    { href: "/inbox", label: "Inbox", icon: Mail },
    { href: "/tasks", label: "Tasks", icon: CheckSquare },
  ],
  [
    { href: "/contracts", label: "Contracts & payments", icon: Banknote },
    { href: "/templates", label: "Templates", icon: FileText },
    { href: "/brain", label: "Company brain", icon: Brain },
    { href: "/forecast", label: "Forecast", icon: TrendingUp },
    { href: "/reports", label: "Reports", icon: BarChart3 },
  ],
];

function Item({ href, label, icon: Icon, badge, active }: { href: string; label: string; icon: typeof Home; badge?: number; active: boolean }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className={`group relative flex h-9 min-h-6 w-11 shrink items-center justify-center rounded-xl transition-colors ${
        active ? "bg-surface-2 text-foreground ring-1 ring-border" : "text-muted hover:bg-surface-2 hover:text-foreground"
      }`}
    >
      <Icon size={20} />
      {badge ? (
        <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-400" aria-label={`${badge} unread`} />
      ) : null}
      <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg bg-foreground px-3 py-1.5 text-sm font-medium text-background opacity-0 shadow-lg group-hover:opacity-100">
        {label}
      </span>
    </Link>
  );
}

export function Sidebar({ isAdmin, unread, initials }: { isAdmin: boolean; unread: number; initials: string }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <nav className="fixed inset-y-3 left-3 z-40 flex w-[68px] flex-col items-center gap-0.5 rounded-2xl border [@media(max-height:640px)]:gap-0 border-border bg-surface/90 py-3 backdrop-blur">
      <Link href="/" className="mb-1 shrink-0 [@media(max-height:540px)]:hidden" aria-label={brand.appName}>
        <Logo width={50} />
      </Link>
      <Link
        href="/assistant"
        aria-label="Assistant"
        className="group relative mb-1 flex h-10 min-h-8 w-11 shrink items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-red-700 text-white"
      >
        <Sparkles size={20} />
        <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg bg-foreground px-3 py-1.5 text-sm font-medium text-background opacity-0 shadow-lg group-hover:opacity-100">
          Assistant
        </span>
      </Link>
      <Item active={active("/search")} href="/search" label="Search" icon={Search} />
      {/* Groups use display:contents so every icon is a direct flex child of the rail and can shrink on short windows. */}
      <div className="contents">
        {groups.map((g, i) => (
          <div key={i} className="contents">
            {i > 0 && <div className="my-1 h-px w-8 shrink-0 bg-border [@media(max-height:540px)]:hidden" />}
            {g.map((it) => (
              <Item key={it.href} {...it} active={active(it.href)} />
            ))}
          </div>
        ))}
      </div>
      <div className="flex-1" />
      <Item active={active("/notifications")} href="/notifications" label="Notifications" icon={Bell} badge={unread} />
      {isAdmin && <Item active={active("/admin")} href="/admin" label="Admin" icon={Shield} />}
      <ThemeToggle className="h-9 min-h-6 shrink" />
      <form action="/api/auth/logout" method="post" className="flex min-h-6 shrink">
        <button aria-label="Sign out" title="Sign out" className="flex h-9 min-h-6 w-11 shrink items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-foreground">
          <LogOut size={18} />
        </button>
      </form>
      <div className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full [@media(max-height:760px)]:hidden bg-gradient-to-br from-zinc-600 to-zinc-800 text-sm font-semibold text-white" title="You">
        {initials}
      </div>
    </nav>
  );
}
