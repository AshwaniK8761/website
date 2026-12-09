// PDF 4.5 / 27-C1: the reset endpoints existed but no screen called them.
// "request" mode: e-mail -> POST /api/auth/forgot-password (same answer whether or not the account exists).
// "reset" mode (opened from the e-mailed /reset-password?token=… link): e-mail + new password -> POST /api/auth/reset-password.
import { useState } from "react";

const inputCls = "w-full mt-1.5 px-3.5 py-2.5 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60";

// PDF 4.5 change password (signed in). The response carries a fresh session token, which the
// fetch wrapper (src/lib/apiAuth.ts) stores; other sessions are signed out by the server.
export function ChangePasswordForm() {
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: cur, newPassword: pw }) });
      const json: any = await res.json().catch(() => ({}));
      setMsg({ ok: res.ok, text: json.message || json.error || (res.ok ? "Password changed." : "Could not change the password.") });
      if (res.ok) { setCur(""); setPw(""); }
    } catch {
      setMsg({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mt-4 pt-4 border-t border-white/10 space-y-2" aria-label="Change password">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Change password</span>
      <input type="password" required value={cur} onChange={(e) => setCur(e.target.value)} placeholder="Current password" aria-label="Current password" className={inputCls} />
      <input type="password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (min. 8)" aria-label="New password" className={inputCls} />
      {msg && <p role="status" className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}
      <button type="submit" disabled={busy} className="w-full py-2 rounded-xl text-xs font-bold border border-amber-500/50 text-amber-300 hover:bg-amber-500/10 disabled:opacity-60">
        {busy ? "Please wait…" : "Change password"}
      </button>
    </form>
  );
}

export function PasswordResetPanel({ token, initialEmail = "", onDone }: { token?: string; initialEmail?: string; onDone: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Outside production the server returns the token when no SMTP is configured, so the flow can be tested end to end.
  const [devToken, setDevToken] = useState<string | undefined>(undefined);
  const activeToken = token || devToken;

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, json: await res.json().catch(() => ({} as any)) };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    // L1: opened from the e-mailed link, the token identifies the account: no e-mail needed
    if (!token && !email.trim()) return setMsg({ ok: false, text: "Enter your e-mail address." });
    if (activeToken && pw !== pw2) return setMsg({ ok: false, text: "Passwords do not match." });
    setBusy(true);
    try {
      if (!activeToken) {
        const { ok, json } = await post("/api/auth/forgot-password", { email: email.trim() });
        setMsg({ ok, text: json.message || (json.error && !/server|sql|supabase/i.test(json.error) ? json.error : "") || "The service is temporarily unavailable. Please try again in a few minutes." });
        if (ok && json.resetToken) setDevToken(json.resetToken);
      } else {
        const { ok, json } = await post("/api/auth/reset-password", { email: email.trim(), token: activeToken, newPassword: pw, confirmPassword: pw2 });
        setMsg({ ok, text: json.message || json.error || "The service is temporarily unavailable. Please try again in a few minutes." });
        if (ok) {
          if (window.location.pathname === "/reset-password") window.history.replaceState(null, "", "/login");
          setTimeout(onDone, 1200);
        }
      }
    } catch {
      setMsg({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3" aria-label={activeToken ? "Set a new password" : "Reset your password"}>
      <p className="text-xs text-slate-300">
        {activeToken ? "Choose a new password for your account." : "Enter your account e-mail. If it exists, we send a reset link valid for 30 minutes."}
      </p>
      {!token && (
        <div>
          <label htmlFor="reset-email" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">E-mail</label>
          <input id="reset-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" className={inputCls} />
        </div>
      )}
      {activeToken && (
        <>
          <div>
            <label htmlFor="reset-pw" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">New password</label>
            <input id="reset-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} className={inputCls} />
          </div>
          <div>
            <label htmlFor="reset-pw2" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Confirm new password</label>
            <input id="reset-pw2" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} minLength={8} className={inputCls} />
          </div>
        </>
      )}
      {msg && <p role="status" className={`text-xs ${msg.ok ? "text-emerald-400" : "text-red-400"}`}>{msg.text}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-amber-500 text-black hover:bg-amber-400 disabled:opacity-60">
          {busy ? "Please wait…" : activeToken ? "Set new password" : "Send reset link"}
        </button>
        <button type="button" onClick={onDone} className="px-4 py-2.5 rounded-xl text-xs font-semibold border border-white/15 text-slate-300 hover:text-white">
          Back to sign in
        </button>
      </div>
    </form>
  );
}
