import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Loader2, Printer, Receipt, RefreshCw, Wallet } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { Expense, Lang, Shift } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface ShiftsExpensesPageProps {
  currency: string;
  lang: Lang;
  onOpenShiftModal: () => void;
}

export function ShiftsExpensesPage({ currency, lang, onOpenShiftModal }: ShiftsExpensesPageProps) {
  const t = getT(lang);
  const [currentShift, setCurrentShift] = useState<Shift | null>(null);
  const [xReport, setXReport] = useState<Shift | null>(null);
  const [history, setHistory] = useState<Shift[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [category, setCategory] = useState("supplies");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [expenseBusy, setExpenseBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [cur, hist, exps] = await Promise.all([
        apiFetch<Shift | null>("/api/v1/shifts/current"),
        apiFetch<Shift[]>("/api/v1/shifts/history"),
        apiFetch<Expense[]>("/api/v1/expenses"),
      ]);
      setCurrentShift(cur);
      setHistory(hist);
      setExpenses(exps);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadAll();
    const id = window.setInterval(loadAll, 30000);
    return () => window.clearInterval(id);
  }, [loadAll]);

  const handleOpenXReport = async () => {
    if (!currentShift) return;
    setError(null);
    try {
      const rep = await apiFetch<Shift>(`/api/v1/shifts/${currentShift.id}/x-report`);
      setXReport(rep);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed to load X-Report");
    }
  };

  const handleAddExpense = async (e: FormEvent) => {
    e.preventDefault();
    if (!category.trim()) {
      setError(lang === "ar" ? "يرجى إدخال البند" : "Please enter a category");
      return;
    }
    const amt = Number(amount);
    if (!amount.trim() || !Number.isFinite(amt) || amt <= 0) {
      setError(lang === "ar" ? "يرجى إدخال مبلغ صحيح أكبر من صفر" : "Please enter a valid amount greater than 0");
      return;
    }
    if (description.trim().length < 2) {
      setError(lang === "ar" ? "يرجى إدخال وصف المصروف (حرفين على الأقل)" : "Please enter a description (at least 2 characters)");
      return;
    }
    setError(null);
    setExpenseBusy(true);
    try {
      await apiFetch("/api/v1/expenses", {
        method: "POST",
        body: JSON.stringify({ category: category.trim(), amount: amt.toFixed(2), description: description.trim() }),
      });
      setAmount("");
      setDescription("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setExpenseBusy(false);
    }
  };

  const bd = currentShift?.cash_breakdown ?? xReport?.cash_breakdown ?? null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Shift Summary */}
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-white flex items-center gap-2">
              <Wallet className="w-5 h-5 text-cyan-400" />
              {currentShift ? t("shiftActiveBadge") : t("shiftClosedBadge")}
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => loadAll()}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5"
                title={t("refresh")}
              >
                <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                {t("refresh")}
              </button>
              {currentShift && (
                <button
                  type="button"
                  onClick={handleOpenXReport}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5 text-cyan-400" />
                  {t("xReport")}
                </button>
              )}
              <button
                onClick={onOpenShiftModal}
                className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
              >
                {currentShift ? t("shiftClose") : t("shiftOpen")}
              </button>
            </div>
          </div>

          {currentShift ? (
            <div className="space-y-2 text-sm bg-[#0b0f19] border border-slate-800 rounded-xl p-4">
              <div className="flex justify-between">
                <span className="text-slate-400">{t("openingFloat")}:</span>
                <span className="font-bold">{formatMoney(currentShift.opening_float, currency, lang)}</span>
              </div>
              {currentShift.cash_breakdown ? (
                <>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs pt-2 border-t border-slate-800/80">
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("gamingRevenue")}:</span>
                      <span className="text-cyan-300 font-semibold">{formatMoney(currentShift.cash_breakdown.gaming_total, currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("cafeteriaRevenue")}:</span>
                      <span className="text-amber-300 font-semibold">{formatMoney(currentShift.cash_breakdown.cafeteria_total, currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("cash")}:</span>
                      <span className="text-emerald-400">{formatMoney(currentShift.cash_breakdown.cash_sales, currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("card")}:</span>
                      <span className="text-slate-200">{formatMoney(currentShift.cash_breakdown.card_sales, currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("wallet")}:</span>
                      <span className="text-slate-200">{formatMoney(currentShift.cash_breakdown.wallet_sales, currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("instapay")}:</span>
                      <span className="text-fuchsia-300">{formatMoney(currentShift.cash_breakdown.instapay_sales, currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("credit")}:</span>
                      <span className="text-slate-200">{formatMoney(currentShift.cash_breakdown.credit_consumed, currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("creditTopUp")}:</span>
                      <span className="text-slate-200">{formatMoney(currentShift.cash_breakdown.credit_topups ?? "0.00", currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("debtCreated")}:</span>
                      <span className="text-slate-200">{formatMoney(currentShift.cash_breakdown.debt_created ?? "0.00", currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("debtSettled")}:</span>
                      <span className="text-emerald-300">{formatMoney(currentShift.cash_breakdown.debt_settled ?? "0.00", currency, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">{t("incomeLabel")}:</span>
                      <span className="text-emerald-300">{formatMoney(currentShift.cash_breakdown.other_income, currency, lang)}</span>
                    </div>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-400">{t("expenses")}:</span>
                    <span className="text-rose-400">-{formatMoney(currentShift.cash_breakdown.expenses_total, currency, lang)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-800 font-extrabold text-cyan-300">
                    <span>{t("expectedCash")}:</span>
                    <span>{formatMoney(currentShift.cash_breakdown.expected_cash, currency, lang)}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 flex justify-between pt-1">
                    <span>
                      {t("openingFloat")} {formatMoney(currentShift.cash_breakdown.opening_float, currency, lang)} + {t("cash")} {formatMoney(currentShift.cash_breakdown.cash_sales, currency, lang)}
                    </span>
                    <span>{t("autoRefreshHint")}</span>
                  </div>
                </>
              ) : (
                <div className="text-xs text-amber-300 pt-2 border-t border-slate-800">
                  {t("blindCloseHint")}
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#0b0f19] text-sm text-slate-400">{t("shiftClosedBadge")}</div>
          )}
        </div>

        {/* Record Shift Expense */}
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Receipt className="w-5 h-5 text-amber-400" />
            {t("addExpense")}
          </h3>
          {error && <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">{error}</div>}
          <form noValidate onSubmit={handleAddExpense} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder={t("category")}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  if (error) setError(null);
                }}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
              />
              <input
                type="number"
                step="0.01"
                min="0.01"
                placeholder={t("amount")}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (error) setError(null);
                }}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder={t("description")}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (error) setError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={expenseBusy}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              {expenseBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              {t("addExpense")}
            </button>
          </form>
        </div>
      </div>

      {/* Shift History */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 overflow-x-auto">
        <h3 className="font-bold text-white mb-3">{t("navShifts")}</h3>
        <table className="w-full text-xs text-start">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-2 text-start">{t("colCashier")}</th>
              <th className="py-2 text-start">{t("colOpened")}</th>
              <th className="py-2 text-start">{t("openingFloat")}</th>
              <th className="py-2 text-start">{t("expectedCash")}</th>
              <th className="py-2 text-start">{t("actualCash")}</th>
              <th className="py-2 text-start">{t("variance")}</th>
              <th className="py-2 text-start">{t("colStatus")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {history.map((sh) => {
              const v = Number(sh.variance ?? 0);
              return (
                <tr key={sh.id}>
                  <td className="py-2.5 font-semibold text-white">{sh.cashier_name}</td>
                  <td className="py-2.5 text-slate-400">{formatDateTime(sh.opened_at, lang)}</td>
                  <td className="py-2.5">{formatMoney(sh.opening_float, currency, lang)}</td>
                  <td className="py-2.5">{sh.expected_cash !== null ? formatMoney(sh.expected_cash, currency, lang) : "—"}</td>
                  <td className="py-2.5">{sh.actual_cash !== null ? formatMoney(sh.actual_cash, currency, lang) : "—"}</td>
                  <td className={`py-2.5 font-bold ${v < 0 ? "text-rose-400" : v > 0 ? "text-emerald-400" : "text-slate-300"}`}>
                    {sh.variance !== null ? formatMoney(sh.variance, currency, lang) : "—"}
                  </td>
                  <td className="py-2.5">{sh.status === "open" ? t("statusOpen") : t("statusClosed")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Expenses List */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5">
        <h3 className="font-bold text-white mb-3">{t("expenses")}</h3>
        <div className="space-y-2 text-xs">
          {expenses.map((ex) => (
            <div key={ex.id} className="flex justify-between items-center p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800">
              <div>
                <span className="font-bold text-amber-300 me-2">[{ex.category}]</span>
                <span className="text-slate-200">{ex.description}</span>
              </div>
              <span className="font-bold text-rose-400">-{formatMoney(ex.amount, currency, lang)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* X-Report Modal */}
      {xReport && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white text-slate-900 rounded-2xl p-5 space-y-3 print-area">
            <div className="text-center border-b border-dashed border-slate-400 pb-3">
              <h3 className="font-extrabold text-lg">{t("xReport")}</h3>
              <p className="text-xs text-slate-600">{xReport.cashier_name} — {formatDateTime(xReport.opened_at, lang)}</p>
            </div>
            {(xReport.cash_breakdown || bd) && (
              <div className="text-xs space-y-1.5 font-mono">
                <div className="flex justify-between">
                  <span>{t("openingFloat")}</span>
                  <span>{formatMoney((xReport.cash_breakdown ?? bd)!.opening_float, currency, lang)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("gamingRevenue")}</span>
                  <span>{formatMoney((xReport.cash_breakdown ?? bd)!.gaming_total, currency, lang)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("cafeteriaRevenue")}</span>
                  <span>{formatMoney((xReport.cash_breakdown ?? bd)!.cafeteria_total, currency, lang)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("cash")}</span>
                  <span>{formatMoney((xReport.cash_breakdown ?? bd)!.cash_sales, currency, lang)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("instapay")} / {t("card")} / {t("wallet")}</span>
                  <span>{formatMoney((xReport.cash_breakdown ?? bd)!.non_cash_total, currency, lang)}</span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>{t("expenses")}</span>
                  <span>-{formatMoney((xReport.cash_breakdown ?? bd)!.expenses_total, currency, lang)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm border-t border-dashed border-slate-400 pt-2">
                  <span>{t("expectedCash")}</span>
                  <span>{formatMoney((xReport.cash_breakdown ?? bd)!.expected_cash, currency, lang)}</span>
                </div>
              </div>
            )}
            <div className="flex gap-2 pt-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs"
              >
                {t("printReceipt")}
              </button>
              <button
                type="button"
                onClick={() => setXReport(null)}
                className="flex-1 py-2 rounded-xl bg-slate-200 text-slate-800 font-bold text-xs"
              >
                {t("cancel")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
