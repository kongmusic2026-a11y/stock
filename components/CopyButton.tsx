"use client";

import { useState } from "react";

export default function CopyButton({ text, label = "複製 SQL" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {
          setDone(false);
        }
      }}
      className="rounded-md border border-[var(--color-line2)] px-2.5 py-1 text-[11px] text-[var(--color-dim)] transition-colors hover:text-[var(--color-text)]"
    >
      {done ? "✓ 已複製" : label}
    </button>
  );
}
