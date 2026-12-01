"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser, supabaseConfigured } from "@/lib/supabase/client";

type Mode = "signin" | "signup";

/** Supabase auth errors are terse and sometimes in English; make them actionable. */
function humanizeAuthError(message: string, code?: string): string {
  const m = `${code ?? ""} ${message}`.toLowerCase();
  if (m.includes("email_address_invalid") || m.includes("invalid email")) {
    return "Email 無效：Supabase 會檢查網域是否存在。請確認沒有打錯（例如 .com 打成 .con），也不要使用 example.com 這類保留域名。";
  }
  if (m.includes("already registered") || m.includes("user_already_exists")) {
    return "這個 Email 已經註冊過了。請直接按「登入」；如果提示 Email 未確認，去信箱找確認信，或者叫我把確認要求關掉。";
  }
  if (m.includes("rate limit") || m.includes("over_email_send")) {
    return "確認信發送太頻繁（Supabase 免費額度每小時只有幾封）。最簡單的做法是關閉 Email 確認，或直接在 Supabase Dashboard 手動建立用戶。";
  }
  if (m.includes("database error saving new user")) {
    return "資料庫的用戶觸發器出錯（handle_new_user）。把這個訊息貼給我，我 1 分鐘內修。";
  }
  if (m.includes("weak password") || m.includes("password should be")) {
    return "密碼太短，至少要 6 個字元。";
  }
  if (m.includes("signups not allowed") || m.includes("signup_disabled")) {
    return "這個 Supabase 專案已停用註冊功能。到 Authentication → Sign In / Providers 開啟 Email 註冊。";
  }
  if (m.includes("invalid login credentials") || m.includes("invalid_credentials")) {
    return "帳號或密碼不正確。如果你未成功註冊過，請先按下面「未有帳號？註冊」。注意：註冊了但未確認 Email，登入都會出同一句 —— 最快是到 Supabase Dashboard → Authentication → Users 手動建立帳號並勾「Auto Confirm User」。";
  }
  if (m.includes("email not confirmed")) {
    return "Email 未確認。去信箱（包括垃圾郵件）點確認連結，或到 Supabase → Authentication → Sign In / Providers → Email 關掉「Confirm email」。";
  }
  return message;
}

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
      if (error) setMsg(humanizeAuthError(error.message, error.code));
      else if (data.session) router.replace(next);
      else
        setInfo(
          "帳號已建立，但仲未登入 —— Supabase 預設要求你先去信箱點確認連結（檢查垃圾郵件）。收唔到信？叫我把確認要求關掉，或者喺 Supabase Dashboard → Authentication → Users 手動加你，勾「Auto Confirm User」。",
        );
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        setMsg(humanizeAuthError(error.message, error.code));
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
            className="w-full rounded-md bg-[var(--color-up)] py-2 text-[13px] font-semibold text-black transition-opacity disabled:opacity-50"
          >
            {busy ? "處理中…" : mode === "signin" ? "登入" : "註冊"}
          </button>
        </form>

        {msg && (
          <p className="mt-3 rounded-md bg-[var(--down-weak)] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--color-down)]">
            {msg}
          </p>
        )}
        {info && (
          <p className="mt-3 rounded-md bg-[var(--info-weak)] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--color-info)]">
            {info}
          </p>
        )}

        <button
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setMsg(null);
            setInfo(null);
          }}
          className="mt-4 text-[12px] text-[var(--color-dim)] underline-offset-2 hover:text-[var(--color-text)] hover:underline"
        >
          {mode === "signin" ? "未有帳號？註冊" : "已有帳號？登入"}
        </button>
      </div>
    </div>
  );
}
