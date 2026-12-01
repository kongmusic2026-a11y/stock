"use client";

import { useTheme } from "@/components/ThemeProvider";

export default function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const light = theme === "light";
  return (
    <button
      onClick={toggle}
      title={light ? "切換到夜間模式" : "切換到日間模式"}
      aria-label="切換主題"
      className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--color-line)] bg-[var(--color-panel)] text-[13px] text-[var(--color-dim)] transition-colors hover:border-[var(--color-line2)] hover:text-[var(--color-text)]"
    >
      {light ? "☀" : "☾"}
    </button>
  );
}
