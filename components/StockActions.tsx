"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser, supabaseConfigured } from "@/lib/supabase/client";

export default function StockActions({
  symbol,
  score,
  verdict,
  entry,
  stop,
  webullUrl,
}: {
  symbol: string;
  score: number;
  verdict: string;
  entry: number | null;
  stop: number | null;
  webullUrl: string;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const sb = supabaseBrowser();
    sb.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: row } = await sb
        .from("watchlist")
        .select("symbol")
        .eq("user_id", data.session.user.id)
        .eq("symbol", symbol)
        .maybeSingle();
      setSaved(Boolean(row));
    });
  }, [symbol]);

  const toggle = async () => {
    if (!supabaseConfigured) {
      setMsg("Supabase 未設定，請先建立 .env.local");
      return;
    }
    setBusy(true);
    setMsg(null);
    const sb = supabaseBrowser();
    const { data } = await sb.auth.getSession();
    if (!data.session) {
      router.push(`/login?next=/stock/${symbol}`);
      setBusy(false);
      return;
    }
    const userId = data.session.user.id;

    if (saved) {
      const { error } = await sb.from("watchlist").delete().eq("user_id", userId).eq("symbol", symbol);
      if (error) setMsg(error.message);
      else setSaved(false);
    } else {
      const { error } = await sb.from("watchlist").upsert(
        {
          user_id: userId,
          symbol,
          score,
          verdict,
          target_entry: entry,
          stop_price: stop,
        },
        { onConflict: "user_id,symbol" },
      );
      if (error) {
        setMsg(
          error.code === "42P01"
            ? "資料表未建立 — 請到 /setup 複製 SQL 到 Supabase 執行一次。"
            : error.message,
        );
      } else {
        setSaved(true);
      }
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={toggle}
        disabled={busy}
        className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors disabled:opacity-50 ${
          saved
            ? "border-[var(--warn-line)] bg-[var(--warn-weak)] text-[var(--color-warn)]"
            : "border-[var(--color-line)] bg-[var(--color-panel)] text-[var(--color-dim)] hover:border-[var(--color-line2)] hover:text-[var(--color-text)]"
        }`}
      >
        {busy ? "處理中…" : saved ? "★ 已在我的觀察名單" : "☆ 加入觀察名單"}
      </button>

      <a
        href={`/journal?symbol=${symbol}&entry=${entry ?? ""}&stop=${stop ?? ""}&score=${score}&verdict=${verdict}`}
        className="rounded-lg border border-[var(--color-line)] bg-[var(--color-panel)] px-3 py-1.5 text-[12.5px] text-[var(--color-dim)] transition-colors hover:border-[var(--color-line2)] hover:text-[var(--color-text)]"
      >
        ＋ 記錄這筆交易
      </a>

      <a
        href={webullUrl}
        target="_blank"
        rel="noreferrer noopener"
        className="rounded-lg border border-[var(--webull-line)] bg-[var(--webull-weak)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--webull)] transition-colors hover:bg-[var(--webull-weak)]"
      >
        Webull ↗
      </a>

      {msg && <span className="text-[11.5px] text-[var(--color-down)]">{msg}</span>}
    </div>
  );
}
