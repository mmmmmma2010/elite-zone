import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Activity, ArrowDownCircle, ArrowUpCircle, Banknote, Loader2, Plus, Wallet, X } from "lucide-react";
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
  const [dateFilter, setDateFilter] = useState<"ALL" | "TODAY" | "CUSTOM">("ALL");
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [modalOpen, setModalOpen] = useState(false);
  const [txType, setTxType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [category, setCategory] = useState("supplies");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const langRef = useRef(lang);
  langRef.current = lang;

  const loadFinance = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (dateFilter === "TODAY") {
        const today = new Date().toISOString().slice(0, 10);
        qs.set("from_date", today);
        qs.set("to_date", today);
      } else if (dateFilter === "CUSTOM") {
        if (fromDate) qs.set("from_date", fromDate);
        if (toDate) qs.set("to_date", toDate);
      }
      const query = qs.toString() ? `?${qs.toString()}` : "";
      const [bal, txs] = await Promise.all([
        apiFetch<FinanceBalance>(`/api/v1/finance/balance${query}`),
        apiFetch<FinanceTransaction[]>(`/api/v1/finance/transactions${query}`),
      ]);
      setBalance(bal);
      setTransactions(txs);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(langRef.current) : "Failed to load finance data");
    }
  }, [dateFilter, fromDate, toDate]);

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
    if (!category.trim()) {
      setModalError(lang === "ar" ? "يرجى إدخال البند" : "Please enter a category");
      return;
    }
    const amt = Number(amount);
    if (!amount.trim() || !Number.isFinite(amt) || amt <= 0) {
      setModalError(lang === "ar" ? "يرجى إدخال مبلغ صحيح أكبر من صفر" : "Please enter a valid amount greater than 0");
      return;
    }
    if (description.trim().length < 2) {
      setModalError(lang === "ar" ? "يرجى إدخال وصف العملية (حرفين على الأقل)" : "Please enter a description (at least 2 characters)");
      return;
    }
    setModalError(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/finance/transactions", {
        method: "POST",
        body: JSON.stringify({
          tx_type: txType,
          category: category.trim(),
          amount: amt.toFixed(2),
          description: description.trim(),
        }),
      });
      setAmount("");
      setDescription("");
      setModalOpen(false);
      await loadFinance();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setSubmitting(false);
    }
  };

  const formatCategory = (cat: string) => {
    if (cat === "gaming_session") return t("catGamingSession");
    if (cat === "cafeteria") return t("catCafeteria");
    if (cat === "supplies") return t("catSupplies");
    if (cat === "cleaning") return t("catCleaning");
    if (cat === "general") return t("catGeneral");
    return cat;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <Banknote className="w-5 h-5 text-cyan-400" />
          {t("navFinance")}
        </h2>
        <button
          type="button"
          onClick={() => {
            setModalError(null);
            setModalOpen(true);
          }}
          className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          {lang === "ar" ? "عملية جديدة" : "New transaction"}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      {balance && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-cyan-500/40">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-cyan-400" />
              {t("treasuryBalance")}
            </div>
            <div className="text-2xl font-extrabold text-cyan-300 mt-1">
              {formatMoney(balance.treasury_balance, currency, lang)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-emerald-500/30">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <ArrowUpCircle className="w-4 h-4 text-emerald-400" />
              {t("incomeLabel")}
            </div>
            <div className="text-2xl font-extrabold text-emerald-400 mt-1">
              +{formatMoney(balance.total_income, currency, lang)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-rose-500/30">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <ArrowDownCircle className="w-4 h-4 text-rose-400" />
              {t("expenseLabel")}
            </div>
            <div className="text-2xl font-extrabold text-rose-400 mt-1">
              -{formatMoney(balance.total_expenses, currency, lang)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
            <div className="text-xs text-slate-400 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-indigo-400" />
              {t("operationsCount")}
            </div>
            <div className="text-2xl font-extrabold text-white mt-1">{filtered.length}</div>
          </div>
        </div>
      )}

      {/* Filters + Ledger */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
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

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as "ALL" | "TODAY" | "CUSTOM")}
              className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-1.5 text-slate-200"
            >
              <option value="ALL">{t("allTime")}</option>
              <option value="TODAY">{t("today")}</option>
              <option value="CUSTOM">{t("customPeriod")}</option>
            </select>
            {dateFilter === "CUSTOM" && (
              <>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-1.5"
                />
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-1.5"
                />
              </>
            )}
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-1.5 text-slate-200"
            >
              <option value="ALL">{t("all")}</option>
              {employees.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 text-start">{t("colType")}</th>
                <th className="py-2 text-start">{t("category")}</th>
                <th className="py-2 text-start">{t("description")}</th>
                <th className="py-2 text-start">{t("colEmployee")}</th>
                <th className="py-2 text-start">{t("amount")}</th>
                <th className="py-2 text-start">{t("colDate")}</th>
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
                  <td className="py-2.5 text-slate-300 font-semibold">{formatCategory(tx.category)}</td>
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

      {/* New Transaction Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form noValidate onSubmit={handleCreate} className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-white">{lang === "ar" ? "عملية جديدة" : "New transaction"}</h3>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setModalError(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {modalError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                {modalError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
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
            <input
              placeholder={t("category")}
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                if (modalError) setModalError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder={`${t("amount")} (${currency})`}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (modalError) setModalError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <textarea
              rows={2}
              placeholder={t("description")}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (modalError) setModalError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setModalError(null);
                }}
                className="flex-1 py-2 rounded-xl bg-slate-800 text-xs font-bold"
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("confirm")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
