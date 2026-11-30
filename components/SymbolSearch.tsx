"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function SymbolSearch({ compact = true }: { compact?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, "");
    if (!sym) return;
    router.push(`/stock/${encodeURIComponent(sym)}`);
    setValue("");
  };

  return (
    <form onSubmit={go} className="relative">
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="輸入代號，例：SOFI"
        spellCheck={false}
        className={`num rounded-md border border-[var(--color-line)] bg-[var(--color-panel)] pl-7 pr-2.5 text-[12px] uppercase text-[var(--color-text)] outline-none placeholder:normal-case placeholder:text-[var(--color-dim2)] focus:border-[var(--color-line2)] ${
          compact ? "w-[150px] py-1.5" : "w-full py-2"
        }`}
      />
      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[var(--color-dim2)]">
        ⌕
      </span>
    </form>
  );
}
