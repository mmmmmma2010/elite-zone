import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowDownCircle, ArrowUpCircle, Banknote, Plus, Wallet } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { FinanceBalance, FinanceTransaction, Lang } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface FinancePageProps {
  currency: string;
  lang: Lang;
}

export function FinancePage({ currency, lang }: FinancePageProps) {
  const t = getT(lang);
  const [balance, setBalance] = useState<FinanceBalance | null>(null);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [filterType, setFilterType] = useState<"ALL" | "INCOME" | "EXPENSE">("ALL");
  const [employeeFilter, setEmployeeFilter] = useState<string>("ALL");

  const [txType, setTxType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [category, setCategory] = useState("supplies");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadFinance = useCallback(async () => {
    try {
      const [bal, txs] = await Promise.all([
        apiFetch<FinanceBalance>("/api/v1/finance/balance"),
        apiFetch<FinanceTransaction[]>("/api/v1/finance/transactions"),
      ]);
      setBalance(bal);
      setTransactions(txs);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed to load finance data");
    }
  }, [lang]);

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  const employees = useMemo(() => {
    const names = new Set<string>();
    for (const tx of transactions) {
      if (tx.employee_name) names.add(tx.employee_name);
    }
    return Array.from(names).sort();
  }, [transactions]);

  const filtered = useMemo(() => {
    return transactions.filter((tx) => {
      if (filterType !== "ALL" && tx.tx_type !== filterType) return false;
      if (employeeFilter !== "ALL" && tx.employee_name !== employeeFilter) return false;
      return true;
    });
  }, [transactions, filterType, employeeFilter]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/finance/transactions", {
        method: "POST",
        body: JSON.stringify({
          tx_type: txType,
          category,
          amount,
          description,
        }),
      });
      setAmount("");
      setDescription("");
      await loadFinance();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <Banknote className="w-5 h-5 text-cyan-400" />
          {t("navFinance")}
        </h2>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      {balance && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-emerald-500/30">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <ArrowUpCircle className="w-4 h-4 text-emerald-400" />
              {t("incomeLabel")}
            </div>
            <div className="text-2xl font-extrabold text-emerald-400 mt-1">
              {formatMoney(balance.total_income, currency, lang)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-rose-500/30">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <ArrowDownCircle className="w-4 h-4 text-rose-400" />
              {t("expenseLabel")}
            </div>
            <div className="text-2xl font-extrabold text-rose-400 mt-1">
              {formatMoney(balance.total_expenses, currency, lang)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-cyan-500/40">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-cyan-400" />
              {t("treasuryBalance")}
            </div>
            <div className="text-2xl font-extrabold text-cyan-300 mt-1">
              {formatMoney(balance.treasury_balance, currency, lang)}
            </div>
          </div>
        </div>
      )}

      {/* Add Treasury Entry */}
      <form
        onSubmit={handleCreate}
        className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
      >
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Type</label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setTxType("INCOME")}
              className={`py-2 rounded-xl text-xs font-bold border ${
                txType === "INCOME"
                  ? "bg-emerald-500 text-slate-950 border-emerald-400"
                  : "bg-[#0b0f19] border-slate-700 text-slate-300"
              }`}
            >
              {t("incomeLabel")}
            </button>
            <button
              type="button"
              onClick={() => setTxType("EXPENSE")}
              className={`py-2 rounded-xl text-xs font-bold border ${
                txType === "EXPENSE"
                  ? "bg-rose-500 text-slate-950 border-rose-400"
                  : "bg-[#0b0f19] border-slate-700 text-slate-300"
              }`}
            >
              {t("expenseLabel")}
            </button>
          </div>
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">{t("category")}</label>
          <input
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">{t("amount")}</label>
          <input
            type="number"
            step="0.01"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">{t("description")}</label>
          <input
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-bold text-sm flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          {t("save")}
        </button>
      </form>

      {/* Filters + Ledger */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1.5">
            {(["ALL", "INCOME", "EXPENSE"] as const).map((tp) => (
              <button
                key={tp}
                type="button"
                onClick={() => setFilterType(tp)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  filterType === tp
                    ? "bg-cyan-500 text-slate-950 border-cyan-400"
                    : "bg-[#0b0f19] border-slate-700 text-slate-300"
                }`}
              >
                {tp === "ALL" ? t("all") : tp === "INCOME" ? t("incomeLabel") : t("expenseLabel")}
              </button>
            ))}
          </div>

          <select
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="ALL">{t("all")}</option>
            {employees.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 text-start">Type</th>
                <th className="py-2 text-start">{t("category")}</th>
                <th className="py-2 text-start">{t("description")}</th>
                <th className="py-2 text-start">Employee</th>
                <th className="py-2 text-start">{t("amount")}</th>
                <th className="py-2 text-start">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((tx) => (
                <tr key={tx.id}>
                  <td className="py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold ${
                        tx.tx_type === "INCOME"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {tx.tx_type === "INCOME" ? t("incomeLabel") : t("expenseLabel")}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-300 font-semibold">{tx.category}</td>
                  <td className="py-2.5 text-slate-200">{tx.description}</td>
                  <td className="py-2.5 text-slate-400">{tx.employee_name}</td>
                  <td
                    className={`py-2.5 font-extrabold ${
                      tx.tx_type === "INCOME" ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {tx.tx_type === "INCOME" ? "+" : "-"}
                    {formatMoney(tx.amount, currency, lang)}
                  </td>
                  <td className="py-2.5 text-slate-400">{formatDateTime(tx.created_at, lang)}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    —
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
