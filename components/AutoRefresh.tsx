"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Re-runs the server component on a timer so prices stay live without a
 * full page reload. `router.refresh()` keeps client state (chart, filters,
 * verification results) intact.
 */
export default function AutoRefresh({
  enabled,
  intervalMs = 60_000,
}: {
  enabled: boolean;
  intervalMs?: number;
}) {
  const router = useRouter();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      router.refresh();
      setTick((t) => t + 1);
    }, intervalMs);
    return () => clearInterval(id);
  }, [router, enabled, intervalMs]);

  if (!enabled) return null;

  return (
    <span className="inline-flex items-center gap-1 text-[10px] text-[var(--color-dim2)]">
      <span className="live-dot h-1 w-1 rounded-full bg-[var(--color-up)]" />
      每 {Math.round(intervalMs / 1000)} 秒自動更新
      <span className="num opacity-60">·{tick}</span>
    </span>
  );
}
