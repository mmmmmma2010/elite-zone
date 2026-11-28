import { useEffect, useState, type FormEvent } from "react";
import { Receipt, Wallet } from "lucide-react";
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
  const [history, setHistory] = useState<Shift[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [category, setCategory] = useState("supplies");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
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
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleAddExpense = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/expenses", {
        method: "POST",
        body: JSON.stringify({ category, amount, description }),
      });
      setAmount("");
      setDescription("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Shift Summary */}
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-white flex items-center gap-2">
              <Wallet className="w-5 h-5 text-cyan-400" />
              {currentShift ? t("shiftActiveBadge") : t("shiftClosedBadge")}
            </h3>
            <button
              onClick={onOpenShiftModal}
              className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
            >
              {currentShift ? t("shiftClose") : t("shiftOpen")}
            </button>
          </div>

          {currentShift ? (
            <div className="space-y-2 text-sm bg-[#0b0f19] border border-slate-800 rounded-xl p-4">
              <div className="flex justify-between">
                <span className="text-slate-400">{t("openingFloat")}:</span>
                <span className="font-bold">{formatMoney(currentShift.opening_float, currency, lang)}</span>
              </div>
              {currentShift.cash_breakdown ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-400">{t("cash")}:</span>
                    <span className="text-emerald-400">{formatMoney(currentShift.cash_breakdown.cash_sales, currency, lang)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">{t("expenses")}:</span>
                    <span className="text-rose-400">-{formatMoney(currentShift.cash_breakdown.expenses_total, currency, lang)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-800 font-extrabold text-cyan-300">
                    <span>{t("expectedCash")}:</span>
                    <span>{formatMoney(currentShift.cash_breakdown.expected_cash, currency, lang)}</span>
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
          {error && <div className="p-2.5 rounded-xl bg-rose-500/15 text-rose-300 text-xs">{error}</div>}
          <form onSubmit={handleAddExpense} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder={t("category")}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
              />
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder={t("amount")}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              placeholder={t("description")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm">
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
              <th className="py-2 text-start">Cashier</th>
              <th className="py-2 text-start">Opened</th>
              <th className="py-2 text-start">{t("openingFloat")}</th>
              <th className="py-2 text-start">{t("expectedCash")}</th>
              <th className="py-2 text-start">{t("actualCash")}</th>
              <th className="py-2 text-start">{t("variance")}</th>
              <th className="py-2 text-start">Status</th>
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
                  <td className="py-2.5">{sh.status}</td>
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
    </div>
  );
}
