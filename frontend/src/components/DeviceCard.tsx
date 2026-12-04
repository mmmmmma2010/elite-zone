import { useEffect, useState } from "react";
import { Clock, Gamepad2, Loader2, Monitor, Pause, Play, QrCode, Sparkles, Timer, UserPlus } from "lucide-react";
import { getT } from "../i18n/translations";
import type { DeviceFloor, Lang } from "../types";
import { elapsedSecondsSince, formatDuration, formatMoney } from "../utils/format";

interface DeviceCardProps {
  device: DeviceFloor;
  currency: string;
  lang: Lang;
  compact?: boolean;
  isBusy?: boolean;
  onStart: (device: DeviceFloor) => void;
  onQuickStartOpen?: (device: DeviceFloor) => void;
  onStartTimed?: (device: DeviceFloor) => void;
  onStartWithCustomer?: (device: DeviceFloor) => void;
  onManage: (device: DeviceFloor) => void;
  onShowQr: (device: DeviceFloor) => void;
}

export function DeviceCard({
  device,
  currency,
  lang,
  compact = false,
  isBusy = false,
  onStart,
  onQuickStartOpen,
  onStartTimed,
  onStartWithCustomer,
  onManage,
  onShowQr,
}: DeviceCardProps) {
  const t = getT(lang);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const session = device.active_session;

  useEffect(() => {
    if (!session || session.status !== "active") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session?.id, session?.status]);

  const elapsedSec = session ? elapsedSecondsSince(session.started_at, nowMs) : 0;
  const plannedSec = session?.planned_minutes ? session.planned_minutes * 60 : null;
  const remainingSec = plannedSec !== null ? plannedSec - elapsedSec : null;
  const isExpired = Boolean(session && session.status === "active" && remainingSec !== null && remainingSec <= 0);

  const badgeColors: Record<string, string> = {
    PS5: "bg-indigo-500/20 text-indigo-300 border-indigo-500/30",
    VIP: "bg-amber-500/20 text-amber-300 border-amber-500/30",
    PS4: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
    PC: "bg-purple-500/20 text-purple-300 border-purple-500/30",
    BILLIARDS: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  };

  const isUnavailable = device.status === "maintenance" || device.status === "offline";

  const cardBorder =
    isUnavailable
      ? "border-slate-700/80 opacity-70"
      : isExpired
        ? "border-rose-500 animate-urgent-glow card-interactive"
        : session?.status === "paused"
          ? "border-slate-500 card-interactive"
          : session
            ? "border-amber-500/60 bg-gradient-to-b from-[#161e31] to-[#131a2a] animate-active-aura card-interactive"
            : "border-emerald-500/40 hover:border-emerald-400 card-interactive";

  const timedProgressPct =
    plannedSec !== null && plannedSec > 0
      ? Math.min(100, Math.max(2, (elapsedSec / plannedSec) * 100))
      : 0;

  return (
    <div className={`rounded-2xl bg-[#131a2a] border ${cardBorder} ${compact ? "p-3" : "p-4"} flex flex-col justify-between transition shadow-lg`}>
      <div>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${badgeColors[device.device_type] ?? badgeColors.PS4}`}>
                {device.device_type === "VIP" ? <Sparkles className="w-3 h-3" /> : device.device_type === "PC" ? <Monitor className="w-3 h-3" /> : <Gamepad2 className="w-3 h-3" />}
                {device.device_type}
              </span>
              {device.active_promotion_name && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/30">
                  <Sparkles className="w-2.5 h-2.5" />
                  {device.active_promotion_name}
                </span>
              )}
            </div>
            <h3 className="text-lg font-extrabold text-white mt-1.5">{device.name}</h3>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onShowQr(device)}
              title={t("showQr")}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-300 border border-slate-700 transition"
            >
              <QrCode className="w-3.5 h-3.5" />
            </button>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${
              isUnavailable
                ? "bg-slate-700 text-slate-300"
                : isExpired
                  ? "bg-rose-500 text-white"
                  : session?.status === "paused"
                    ? "bg-slate-600 text-slate-100"
                    : session
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                      : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
            }`}
          >
            {session && session.status === "active" && (
              <span className={`live-dot ${isExpired ? "bg-white text-white" : "bg-amber-400 text-amber-400"}`} />
            )}
            {device.status === "maintenance"
              ? t("maintenance")
              : device.status === "offline"
                ? t("offline")
              : isExpired
                ? t("expired")
                : session?.status === "paused"
                  ? t("paused")
                  : session
                    ? t("occupied")
                    : t("available")}
            </span>
          </div>
        </div>

        {session ? (
          <div className="space-y-2.5 my-3 p-3 rounded-xl bg-[#0b0f19]/90 border border-slate-800">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 flex items-center gap-1.5">
                {session.status === "paused" ? <Pause className="w-3.5 h-3.5" /> : <Timer className="w-3.5 h-3.5 text-cyan-400" />}
                {session.billing_mode === "match"
                  ? t("modeMatch")
                  : session.billing_mode === "timed"
                    ? t("modeTimed")
                    : t("modeOpen")}
                {session.status === "active" && plannedSec === null && (
                  <span data-testid="session-live-eq" className="eq-bars text-cyan-400 ms-1" aria-hidden="true">
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                  </span>
                )}
              </span>
              <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-bold">
                {session.current_mode === "multi"
                  ? t("multi")
                  : session.current_mode === "match"
                    ? `${session.segments.reduce((acc, s) => acc + (s.mode === "match" ? s.match_count : 0), 0)} ${t("match")}`
                    : t("single")}
              </span>
            </div>

            <div className="text-2xl font-mono font-extrabold tracking-wider tabular-nums text-center py-1 text-white">
              {remainingSec !== null
                ? `${remainingSec < 0 ? "-" : ""}${formatDuration(Math.abs(remainingSec))}`
                : formatDuration(elapsedSec)}
            </div>

            {plannedSec !== null && plannedSec > 0 && (
              <div data-testid="session-progress" className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-1000 ease-linear progress-sheen ${
                    isExpired ? "bg-rose-500" : timedProgressPct >= 80 ? "bg-amber-400" : "bg-cyan-400"
                  }`}
                  style={{ width: `${timedProgressPct}%` }}
                />
              </div>
            )}

            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-800">
              <span className="text-slate-400">{t("grandTotal")}:</span>
              <span className="font-extrabold text-sm text-cyan-300">
                {formatMoney(session.grand_total, currency, lang)}
              </span>
            </div>
          </div>
        ) : (
          <div className="my-3 p-3 rounded-xl bg-[#0b0f19]/60 border border-slate-800/80 text-xs space-y-1.5 text-slate-400">
            <div className="flex justify-between">
              <span>{t("single")}:</span>
              <span className="text-slate-200 font-semibold">{formatMoney(device.rate_single, currency, lang)}/h</span>
            </div>
            <div className="flex justify-between">
              <span>{t("multi")}:</span>
              <span className="text-slate-200 font-semibold">{formatMoney(device.rate_multi, currency, lang)}/h</span>
            </div>
            {device.supports_matches !== false && (
              <div className="flex justify-between">
                <span>{t("match")}:</span>
                <span className="text-slate-200 font-semibold">{formatMoney(device.rate_match, currency, lang)}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {isUnavailable ? null : session ? (
        <button
          onClick={() => onManage(device)}
          className="group w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 hover:shadow-[0_6px_18px_-6px_rgba(245,158,11,0.6)] text-slate-950 font-bold text-sm transition"
        >
          {t("manageSession")}
        </button>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => (onQuickStartOpen ? onQuickStartOpen(device) : onStart(device))}
              className="group py-2 px-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 hover:shadow-[0_6px_18px_-6px_rgba(16,185,129,0.55)] text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1 transition"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current transition-transform duration-200 group-hover:scale-110" />
              )}
              {t("startOpen")}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => (onStartTimed ? onStartTimed(device) : onStart(device))}
              className="group py-2 px-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 disabled:opacity-50 border border-cyan-500/40 text-cyan-300 font-bold text-xs flex items-center justify-center gap-1 transition"
            >
              <Clock className="w-3.5 h-3.5 transition-transform duration-200 group-hover:rotate-12" />
              {t("setTime")}
            </button>
          </div>
          {onStartWithCustomer && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onStartWithCustomer(device)}
              className="group w-full py-1.5 px-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 disabled:opacity-50 text-slate-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <UserPlus className="w-3.5 h-3.5 text-cyan-400 transition-transform duration-200 group-hover:scale-110" />
              {t("startWithCustomer")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
