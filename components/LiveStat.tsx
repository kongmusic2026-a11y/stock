"use client";

import { useLive } from "@/components/LiveContext";
import { Stat } from "@/components/ui";
import { money } from "@/lib/format";

/** "Distance from the high of day" recomputed from the live tick. */
export default function LiveStat({ hod, initialPullback }: { hod: number | null; initialPullback: number | null }) {
  const { tick, status } = useLive();
  const price = tick?.price ?? null;
  const pb = price && hod ? ((hod - price) / hod) * 100 : initialPullback;

  return (
    <Stat
      label="距今日高點"
      value={pb !== null ? `-${pb.toFixed(2)}%` : "—"}
      tone={pb === null ? "default" : pb > 8 ? "down" : pb > 2 ? "warn" : "default"}
      hint={hod ? `高點 ${money(hod)}${status === "live" ? " · 即時" : ""}` : undefined}
    />
  );
}
