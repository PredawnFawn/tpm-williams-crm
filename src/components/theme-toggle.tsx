"use client";

import { Moon, Sun } from "lucide-react";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const toggle = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Switch between light and dark mode"
      title="Light / dark mode"
      className={`flex w-11 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-foreground ${className || "h-11"}`}
    >
      <Sun size={18} className="only-dark" />
      <Moon size={18} className="only-light" />
    </button>
  );
}
