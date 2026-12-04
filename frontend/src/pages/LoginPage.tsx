import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Gamepad2, Loader2, Lock, User as UserIcon } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { AuthResponse, Lang } from "../types";

interface LoginPageProps {
  lang: Lang;
  onToggleLang: () => void;
  onSuccess: (auth: AuthResponse) => void;
}

// Demo quick-login buttons are a local-development convenience only. They are stripped from
// production builds (and the backend rejects demo passwords when APP_ENV=production).
const SHOW_DEMO_LOGIN = import.meta.env.DEV && import.meta.env.VITE_HIDE_DEMO_LOGIN !== "true";

export function LoginPage({ lang, onToggleLang, onSuccess }: LoginPageProps) {
  const t = getT(lang);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const auth = await apiFetch<AuthResponse>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      onSuccess(auth);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.localized(lang));
      } else {
        setError("Connection error");
      }
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[#0b0f1a] relative overflow-hidden flex items-center justify-center p-4">
      <div className="pointer-events-none absolute -top-24 -start-24 w-80 h-80 rounded-full bg-cyan-500/15 blur-3xl animate-ambient-float" />
      <div className="pointer-events-none absolute -bottom-24 -end-24 w-96 h-96 rounded-full bg-indigo-500/15 blur-3xl animate-ambient-float-slow" />

      <div className="relative z-10 animate-card-enter w-full max-w-md bg-[#131a2a] border border-slate-800 rounded-2xl shadow-2xl p-8">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 transition-transform duration-300 hover:scale-105 hover:shadow-[0_0_20px_rgba(6,182,212,0.3)]">
              <Gamepad2 className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-white tracking-tight">{t("appTitle")}</h1>
              <p className="text-xs text-slate-400">{t("appSubtitle")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
          >
            {lang === "ar" ? "EN" : "عربي"}
          </button>
        </div>

        <h2 className="text-lg font-bold text-slate-100 mb-4">{t("loginTitle")}</h2>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-sm animate-shake">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-slate-300 mb-1.5">{t("username")}</label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-[#0b0f1a] border border-slate-700 rounded-xl py-2.5 ps-10 pe-4 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-1.5">{t("password")}</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute top-3.5 start-3.5" />
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[#0b0f1a] border border-slate-700 rounded-xl py-2.5 ps-10 pe-10 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                aria-label="Show password"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute top-3 end-3 text-slate-400 hover:text-cyan-400"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 hover:shadow-[0_10px_24px_-8px_rgba(6,182,212,0.65)] disabled:opacity-50 text-slate-950 font-bold text-base transition flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {t("signIn")}
          </button>
        </form>

        {SHOW_DEMO_LOGIN && (
        <div className="mt-6 pt-5 border-t border-slate-800">
          <p className="text-xs text-slate-400 mb-2.5">{t("demoQuickLogin")}</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => fillDemo("owner", "owner123")}
              className="card-interactive px-2 py-2 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-xs font-semibold"
            >
              {t("owner")}
            </button>
            <button
              type="button"
              onClick={() => fillDemo("manager", "manager123")}
              className="card-interactive px-2 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold"
            >
              {t("manager")}
            </button>
            <button
              type="button"
              onClick={() => fillDemo("cashier", "cashier123")}
              className="card-interactive px-2 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold"
            >
              {t("cashier")}
            </button>
            <button
              type="button"
              onClick={() => fillDemo("superadmin", "superadmin123")}
              className="card-interactive px-2 py-2 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-300 text-xs font-semibold"
            >
              {t("super_admin")}
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
