"use client";

/* eslint-disable @next/next/no-img-element -- AI-designed SVG shown as a data URL, so it can never run code */
import { useState } from "react";
import { Download, Copy, Check } from "lucide-react";

/** Show an AI-designed visual and let the person download it as PNG (for LinkedIn) or SVG. */
export function Visual({ svg, name, className = "" }: { svg: string; name: string; className?: string }) {
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return <img src={src} alt={`Visual for ${name}`} className={`w-full rounded-xl border border-border bg-white ${className}`} />;
}

function fileName(name: string, ext: string) {
  return `${name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "visual"}.${ext}`;
}

export function DownloadVisual({ svg, name }: { svg: string; name: string }) {
  const [busy, setBusy] = useState(false);
  async function png() {
    setBusy(true);
    try {
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await img.decode();
      const w = img.naturalWidth || 1080;
      const h = img.naturalHeight || 1350;
      // Draw at the design size (1080 wide), or double it for small designs.
      const scale = w < 1000 ? 2 : 1;
      const canvas = document.createElement("canvas");
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      if (blob) save(blob, fileName(name, "png"));
    } finally {
      setBusy(false);
    }
  }
  function save(blob: Blob, file: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn-primary" onClick={png} disabled={busy}><Download size={14} /> Download PNG</button>
      <button className="btn" onClick={() => save(new Blob([svg], { type: "image/svg+xml" }), fileName(name, "svg"))}>SVG</button>
    </div>
  );
}

export function CopyText({ text, label = "Copy text" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? "Copied" : label}
    </button>
  );
}
