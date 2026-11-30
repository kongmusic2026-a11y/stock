"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser, supabaseConfigured } from "@/lib/supabase/client";

type Mode = "signin" | "signup";

export default function LoginForm({ next }: { next: string }) {
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) return;
    supabaseBrowser()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) router.replace(next);
      });
  }, [router, next]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      setMsg("Supabase 未設定：請建立 .env.local 並填入 NEXT_PUBLIC_SUPABASE_URL / ANON_KEY。");
      return;
    }
    setBusy(true);
    setMsg(null);
    setInfo(null);
    const sb = supabaseBrowser();

    if (mode === "signup") {
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) setMsg(error.message);
      else if (data.session) router.replace(next);
      else
        setInfo(
          "帳號已建立。Supabase 預設需要 Email 確認 — 請去信箱點確認連結，或到 Supabase → Authentication → Providers → Email 關閉「Confirm email」。",
        );
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        setMsg(
          /email not confirmed/i.test(error.message)
            ? "Email 未確認。請去信箱點確認連結，或到 Supabase → Authentication → Providers → Email 關閉「Confirm email」。"
            : error.message,
        );
      } else {
        router.replace(next);
      }
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto max-w-[380px] pt-10">
      <div className="card p-6">
        <h1 className="text-[17px] font-bold">
          {mode === "signin" ? "登入 DIP RADAR" : "建立帳號"}
        </h1>
        <p className="mt-1 text-[12px] leading-relaxed text-[var(--color-dim)]">
          登入後可以儲存觀察名單、記錄每筆交易，系統會用你自己的數據計算勝率與實際 R 值。
        </p>

        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label className="text-[11px] text-[var(--color-dim2)]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className="mt-1 w-full rounded-md border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2 text-[13px] outline-none focus:border-[var(--color-line2)]"
            />
          </div>
          <div>
            <label className="text-[11px] text-[var(--color-dim2)]">密碼</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              className="mt-1 w-full rounded-md border border-[var(--color-line)] bg-[var(--color-panel2)] px-3 py-2 text-[13px] outline-none focus:border-[var(--color-line2)]"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-md bg-[#1fd67f] py-2 text-[13px] font-semibold text-black transition-opacity disabled:opacity-50"
          >
            {busy ? "處理中…" : mode === "signin" ? "登入" : "註冊"}
          </button>
        </form>

        {msg && (
          <p className="mt-3 rounded-md bg-[#ff4d5e]/10 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--color-down)]">
            {msg}
          </p>
        )}
        {info && (
          <p className="mt-3 rounded-md bg-[#4cc2ff]/10 px-3 py-2 text-[11.5px] leading-relaxed text-[#4cc2ff]">
            {info}
          </p>
        )}

        <button
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setMsg(null);
            setInfo(null);
          }}
          className="mt-4 text-[12px] text-[var(--color-dim)] underline-offset-2 hover:text-white hover:underline"
        >
          {mode === "signin" ? "未有帳號？註冊" : "已有帳號？登入"}
        </button>
      </div>
    </div>
  );
}
