import { useState, type FormEvent } from "react";
import { Play, X } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { Customer, DeviceFloor, Lang, SessionDetail } from "../types";
import { formatMoney } from "../utils/format";

interface StartSessionModalProps {
  device: DeviceFloor;
  customers: Customer[];
  currency: string;
  lang: Lang;
  onClose: () => void;
  onStarted: (session: SessionDetail) => void;
}

export function StartSessionModal({
  device,
  customers,
  currency,
  lang,
  onClose,
  onStarted,
}: StartSessionModalProps) {
  const t = getT(lang);
  const [billingMode, setBillingMode] = useState<"open" | "timed" | "match">("open");
  const [playerMode, setPlayerMode] = useState<"single" | "multi">("single");
  const [plannedMinutes, setPlannedMinutes] = useState<number>(60);
  const [customerId, setCustomerId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const session = await apiFetch<SessionDetail>("/api/v1/sessions/start", {
        method: "POST",
        body: JSON.stringify({
          device_id: device.id,
          billing_mode: billingMode,
          player_mode: playerMode,
          planned_minutes: billingMode === "timed" ? plannedMinutes : null,
          customer_id: customerId || null,
        }),
      });
      onStarted(session);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-extrabold text-white">
            {t("startSession")} — {device.name}
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-slate-400 mb-2">{t("billingMode")}</label>
            <div className="grid grid-cols-3 gap-2">
              {(["open", "timed", "match"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBillingMode(m)}
                  className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                    billingMode === m
                      ? "bg-cyan-500/20 border-cyan-500 text-cyan-300"
                      : "bg-[#0b0f19] border-slate-700 text-slate-300"
                  }`}
                >
                  {m === "open" ? t("modeOpen") : m === "timed" ? t("modeTimed") : t("modeMatch")}
                </button>
              ))}
            </div>
          </div>

          {billingMode !== "match" && (
            <div>
              <label className="block text-xs text-slate-400 mb-2">{t("single")} / {t("multi")}</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPlayerMode("single")}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                    playerMode === "single"
                      ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                      : "bg-[#0b0f19] border-slate-700 text-slate-300"
                  }`}
                >
                  {t("single")} ({formatMoney(device.rate_single, currency, lang)})
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerMode("multi")}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                    playerMode === "multi"
                      ? "bg-indigo-500/20 border-indigo-500 text-indigo-300"
                      : "bg-[#0b0f19] border-slate-700 text-slate-300"
                  }`}
                >
                  {t("multi")} ({formatMoney(device.rate_multi, currency, lang)})
                </button>
              </div>
            </div>
          )}

          {billingMode === "timed" && (
            <div>
              <label className="block text-xs text-slate-400 mb-2">{t("minutes")}</label>
              <div className="grid grid-cols-4 gap-2 mb-2">
                {[30, 60, 90, 120].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setPlannedMinutes(mins)}
                    className={`py-2 rounded-lg text-xs font-bold border ${
                      plannedMinutes === mins
                        ? "bg-cyan-500 text-slate-950 border-cyan-400"
                        : "bg-[#0b0f19] text-slate-300 border-slate-700"
                    }`}
                  >
                    {mins}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={1440}
                value={plannedMinutes}
                onChange={(e) => setPlannedMinutes(Number(e.target.value) || 60)}
                className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">{t("optionalCustomer")}</label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100"
            >
              <option value="">—</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatMoney(c.balance, currency, lang)})
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4 fill-current" />
            {loading ? "..." : t("startSession")}
          </button>
        </form>
      </div>
    </div>
  );
}
