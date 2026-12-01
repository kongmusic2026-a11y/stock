import CopyButton from "@/components/CopyButton";
import { SETUP_SQL } from "@/lib/sql";

export const metadata = { title: "安裝設定 · DIP RADAR" };

const STEPS = [
  {
    t: "1. 建立資料表",
    d: "打開 Supabase Dashboard → 左側 SQL Editor → New query，貼上下方 SQL，按 Run。只需做一次，可重複執行。",
  },
  {
    t: "2. 關閉 Email 確認（可選）",
    d: "Authentication → Providers → Email → 關掉 “Confirm email”。否則註冊後要先去信箱點確認連結才可以登入。",
  },
  {
    t: "3. 填寫環境變數",
    d: "建立 .env.local（複製 .env.local.example），填入 NEXT_PUBLIC_SUPABASE_URL 與 NEXT_PUBLIC_SUPABASE_ANON_KEY。Vercel 上在 Project → Settings → Environment Variables 設定。",
  },
  {
    t: "4. 開啟快照功能（可選）",
    d: "想要把每日掃描結果寫入 analysis_snapshots 做復盤，需要再加 SUPABASE_SERVICE_ROLE_KEY（只放伺服器端，絕不可加 NEXT_PUBLIC_ 前綴）。",
  },
];

export default function SetupPage() {
  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <div>
        <h1 className="text-[19px] font-bold">安裝設定</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--color-dim)]">
          分析功能完全即時計算，<span className="text-[var(--color-text)]">不需要資料庫就可以用</span>。
          Supabase 只用來儲存你的觀察名單、交易紀錄與每日快照。
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {STEPS.map((s) => (
          <div key={s.t} className="card px-4 py-3">
            <h2 className="text-[12.5px] font-semibold text-[var(--color-text)]">{s.t}</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--color-dim)]">{s.d}</p>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-2.5">
          <h2 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-dim2)]">
            schema.sql
          </h2>
          <CopyButton text={SETUP_SQL} />
        </div>
        <pre className="max-h-[520px] overflow-auto bg-[var(--color-panel2)] p-4 text-[10.5px] leading-relaxed text-[var(--color-dim)]">
          {SETUP_SQL}
        </pre>
      </div>

      <div className="card px-4 py-3">
        <h2 className="text-[12.5px] font-semibold">用 Supabase CLI（如果你有裝）</h2>
        <pre className="mt-1.5 overflow-x-auto rounded-md bg-[var(--color-panel2)] p-3 text-[11px] text-[var(--color-dim)]">
{`supabase link --project-ref yifgexgtbphiotdxosmh
supabase db push`}
        </pre>
      </div>
    </div>
  );
}
