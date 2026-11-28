import { useState, type FormEvent } from "react";
import { X, ShieldCheck } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { Lang, Shift, ShiftBrief } from "../types";
import { formatMoney } from "../utils/format";

interface OpenCloseShiftModalProps {
  lang: Lang;
  currency: string;
  activeShift: ShiftBrief | null;
  onClose: () => void;
  onCompleted: (closedShiftReport?: Shift) => void;
}

export function OpenCloseShiftModal({
  lang,
  currency,
  activeShift,
  onClose,
  onCompleted,
}: OpenCloseShiftModalProps) {
  const t = getT(lang);
  const isClosing = Boolean(activeShift);
  const [amount, setAmount] = useState(isClosing ? "" : "200.00");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closedReport, setClosedReport] = useState<Shift | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (isClosing) {
        const res = await apiFetch<Shift>("/api/v1/shifts/close", {
          method: "POST",
          body: JSON.stringify({ actual_cash: amount || "0.00", notes: notes || null }),
        });
        setClosedReport(res);
      } else {
        await apiFetch<Shift>("/api/v1/shifts/open", {
          method: "POST",
          body: JSON.stringify({ opening_float: amount || "0.00" }),
        });
        onCompleted();
      }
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
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            {isClosing ? t("shiftClose") : t("shiftOpen")}
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {closedReport ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-400">{t("openingFloat")}:</span>
                <span className="font-semibold">{formatMoney(closedReport.opening_float, currency, lang)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t("expectedCash")}:</span>
                <span className="font-semibold text-cyan-300">{formatMoney(closedReport.expected_cash, currency, lang)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t("actualCash")}:</span>
                <span className="font-semibold">{formatMoney(closedReport.actual_cash, currency, lang)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-800 text-base font-bold">
                <span>{t("variance")}:</span>
                <span
                  className={
                    Number(closedReport.variance) < 0
                      ? "text-rose-400"
                      : Number(closedReport.variance) > 0
                        ? "text-emerald-400"
                        : "text-slate-200"
                  }
                >
                  {formatMoney(closedReport.variance, currency, lang)}{" "}
                  {Number(closedReport.variance) < 0
                    ? `(${t("shortage")})`
                    : Number(closedReport.variance) > 0
                      ? `(${t("surplus")})`
                      : `(${t("balanced")})`}
                </span>
              </div>
            </div>
            <button
              onClick={() => onCompleted(closedReport)}
              className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
            >
              {t("confirm")}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {isClosing && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
                {t("blindCloseHint")}
              </div>
            )}
            {error && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
                {error}
              </div>
            )}
            <div>
              <label className="block text-sm text-slate-300 mb-1.5">
                {isClosing ? t("actualCash") : t("openingFloat")} ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-4 py-2.5 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            {isClosing && (
              <div>
                <label className="block text-sm text-slate-300 mb-1.5">{t("notes")}</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-4 py-2 text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
              >
                {loading ? "..." : t("confirm")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
