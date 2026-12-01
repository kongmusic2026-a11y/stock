"use client";

import { useEffect, useState } from "react";

interface InsightResponse {
  enabled: boolean;
  text?: string;
  model?: string;
  error?: string;
  hint?: string;
}

export default function AiInsightCard({ symbol }: { symbol: string }) {
  const [data, setData] = useState<InsightResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/insight/${encodeURIComponent(symbol)}`, { cache: "no-store" });
        const json = (await res.json()) as InsightResponse;
        if (alive) setData(json);
      } catch {
        if (alive) setData({ enabled: true, error: "無法連線" });
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [symbol]);

  return (
    <section className="card px-5 py-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
          AI 解讀
        </h2>
        <span className="num text-[10px] text-[var(--color-dim2)]">
          {data?.model ?? "DeepSeek"}
        </span>
      </div>

      {loading && (
        <div className="mt-2 space-y-2">
          <div className="h-3 w-[92%] animate-pulse rounded bg-[var(--color-panel2)]" />
          <div className="h-3 w-[85%] animate-pulse rounded bg-[var(--color-panel2)]" />
          <div className="h-3 w-[60%] animate-pulse rounded bg-[var(--color-panel2)]" />
          <p className="text-[10.5px] text-[var(--color-dim2)]">正在請模型閱讀行情與新聞…</p>
        </div>
      )}

      {!loading && data && !data.enabled && (
        <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--color-dim2)]">
          未啟用（{data.hint}）。在 Vercel 加上環境變數 <code className="text-[var(--color-dim)]">DEEPINFRA_API_KEY</code>{" "}
          後重新部署即可開啟。
        </p>
      )}

      {!loading && data?.enabled && data.text && (
        <p className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--color-text)]">
          {data.text}
        </p>
      )}

      {!loading && data?.enabled && !data.text && (
        <p className="mt-2 text-[11.5px] text-[var(--color-warn)]">
          AI 暫時沒有回應{data.error ? `（${data.error}）` : ""}，請稍後重試。
        </p>
      )}
    </section>
  );
}
