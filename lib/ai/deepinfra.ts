import { TtlCache } from "@/lib/market/http";
import type { Analysis } from "@/lib/analysis/types";

const URL = "https://api.deepinfra.com/v1/openai/chat/completions";
const DEFAULT_MODEL = "deepseek-ai/DeepSeek-V4.1-Flash";

export const aiEnabled = Boolean(process.env.DEEPINFRA_API_KEY);
export const aiModel = process.env.DEEPINFRA_MODEL ?? DEFAULT_MODEL;

export interface AiInsight {
  text: string;
  model: string;
  generatedAt: number;
}

const cache = new TtlCache<AiInsight>(300_000);

function buildPrompt(a: Analysis): string {
  const m = a.metrics;
  const headlines = a.news.slice(0, 5).map((n) => `- ${n.title}`).join("\n") || "（無相關新聞）";
  const plan = a.plan
    ? `入場 ${a.plan.entryLow}-${a.plan.entryHigh} / 止損 ${a.plan.stop} / 目標1 ${a.plan.target1} / R:R ${a.plan.rr}（${a.plan.quality}）`
    : "無交易計劃（模型判斷不值得入場）";

  return `你是一位美股日內交易員的風險顧問。以下是一隻股票此刻的量化分析。用 3–4 句繁體中文（香港用語）寫出判斷：

1) 為什麼它今日在升？（只根據下面新聞標題；若標題與股價無關，直接講「沒有明確催化劑」）
2) 現在的回調值不值得買？（要引用數字，例如回調幅度、VWAP、RVOL）
3) 最大的風險是什麼？
4) 什麼情況會令這個判斷失效？

要求：直接給判斷，不要重複羅列數據，不要加免責聲明，全篇 180 字以內。

【量化快照】
股票：${a.symbol}（${a.name}）｜板塊：${a.sector ?? "未知"}
價格：${a.price}｜今日：${a.changePct.toFixed(2)}%｜一週：${a.quote.perfWeek?.toFixed(1) ?? "—"}%
RVOL：${a.quote.rvol?.toFixed(2) ?? "—"}×｜流通股：${a.quote.floatShares ? Math.round(a.quote.floatShares / 1e6) + "M" : "未知"}
VWAP：${m.vwap ?? "—"}（價格${m.aboveVwap ? "在上" : "在下"}）｜距今日高點：${m.pullbackFromHodPct?.toFixed(2) ?? "—"}%
回調量能：${m.volumeContraction ? (m.volumeContraction * 100).toFixed(0) + "%" : "—"}｜高低點結構：更高低點 ${m.higherLows} 個、更低高點 ${m.lowerHighs} 個
模型評分：${a.score}/100（${a.verdict}）｜型態：${a.setup}
交易計劃：${plan}

【新聞標題】
${headlines}`;
}

export async function aiInsight(a: Analysis): Promise<AiInsight | null> {
  const key = process.env.DEEPINFRA_API_KEY;
  if (!key) return null;

  const cacheKey = `${a.symbol}|${Math.round(a.price * 100)}|${a.verdict}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: aiModel,
        messages: [
          {
            role: "system",
            content:
              "你是紀律嚴明的美股日內交易風險顧問，說話直接、務實，用香港繁體中文。你只根據提供的數據判斷，不確定就說不確定。",
          },
          { role: "user", content: buildPrompt(a) },
        ],
        temperature: 0.35,
        max_tokens: 400,
      }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });

    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      model?: string;
    };
    const text = json.choices?.[0]?.message?.content?.trim();
    if (!text) return null;

    const insight: AiInsight = {
      text,
      model: json.model ?? aiModel,
      generatedAt: Math.floor(Date.now() / 1000),
    };
    return cache.set(cacheKey, insight);
  } catch {
    return null;
  }
}
