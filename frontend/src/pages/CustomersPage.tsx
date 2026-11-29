import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, Plus, Users } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { Customer, CustomerTransaction, Lang } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface CustomersPageProps {
  customers: Customer[];
  currency: string;
  lang: Lang;
  onRefresh: () => void;
}

export function CustomersPage({ customers, currency, lang, onRefresh }: CustomersPageProps) {
  const t = getT(lang);
  const [subTab, setSubTab] = useState<"active" | "archived">("active");
  const [allCustomers, setAllCustomers] = useState<Customer[]>(customers);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [payTarget, setPayTarget] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "wallet" | "card" | "instapay">("cash");
  const [ledger, setLedger] = useState<CustomerTransaction[]>([]);
  const [ledgerCustomer, setLedgerCustomer] = useState<Customer | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const rows = await apiFetch<Customer[]>("/api/v1/customers?include_archived=true");
      setAllCustomers(rows);
    } catch {
      setAllCustomers(customers);
    }
  }, [customers]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const visibleCustomers = allCustomers.filter((c) =>
    subTab === "archived" ? Boolean(c.archived_at) : !c.archived_at,
  );

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/customers", {
        method: "POST",
        body: JSON.stringify({ name, phone: phone || null }),
      });
      setName("");
      setPhone("");
      onRefresh();
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handlePay = async (e: FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setError(null);
    try {
      await apiFetch(`/api/v1/customers/${payTarget.id}/pay`, {
        method: "POST",
        body: JSON.stringify({ tx_type: "repayment", payment_method: payMethod, amount: payAmount }),
      });
      setPayTarget(null);
      setPayAmount("");
      onRefresh();
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleArchiveToggle = async (cust: Customer) => {
    setError(null);
    try {
      const action = cust.archived_at ? "restore" : "archive";
      await apiFetch(`/api/v1/customers/${cust.id}/${action}`, { method: "POST" });
      onRefresh();
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const openLedger = async (cust: Customer) => {
    setLedgerCustomer(cust);
    const rows = await apiFetch<CustomerTransaction[]>(`/api/v1/customers/${cust.id}/ledger`);
    setLedger(rows);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <Users className="w-5 h-5 text-cyan-400" />
          {t("customersTitle")}
        </h2>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab("active")}
            className={`px-4 py-2 rounded-xl text-xs font-bold border ${
              subTab === "active"
                ? "bg-cyan-500 text-slate-950 border-cyan-400"
                : "bg-[#131a2a] border-slate-800 text-slate-300"
            }`}
          >
            {t("activeTab")}
          </button>
          <button
            type="button"
            onClick={() => setSubTab("archived")}
            className={`px-4 py-2 rounded-xl text-xs font-bold border ${
              subTab === "archived"
                ? "bg-cyan-500 text-slate-950 border-cyan-400"
                : "bg-[#131a2a] border-slate-800 text-slate-300"
            }`}
          >
            {t("archivedTab")}
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/15 text-rose-300 text-sm">{error}</div>}

      {subTab === "active" && (
        <form onSubmit={handleAdd} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 flex flex-wrap gap-3">
          <input
            required
            placeholder={lang === "ar" ? "اسم العميل" : "Customer Name"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 min-w-[180px] bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
          />
          <input
            placeholder={lang === "ar" ? "رقم الهاتف" : "Phone"}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-48 bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm flex items-center gap-1">
            <Plus className="w-4 h-4" />
            {t("addCustomer")}
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleCustomers.map((c) => {
          const bal = Number(c.balance);
          return (
            <div key={c.id} className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800 space-y-3">
              <div className="flex justify-between items-start">
                <div>
                  <div className="font-bold text-white">{c.name}</div>
                  <div className="text-xs text-slate-400">{c.phone || "—"}</div>
                </div>
                <div className={`font-extrabold text-sm ${bal < 0 ? "text-rose-400" : bal > 0 ? "text-emerald-400" : "text-slate-300"}`}>
                  {formatMoney(c.balance, currency, lang)}
                  <div className="text-[10px] text-end">
                    {bal < 0 ? t("debtLabel") : bal > 0 ? t("creditLabel") : ""}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                {!c.archived_at && (
                  <button
                    onClick={() => setPayTarget(c)}
                    className="flex-1 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-bold"
                  >
                    {t("repayDebt")}
                  </button>
                )}
                <button
                  onClick={() => openLedger(c)}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  Ledger
                </button>
                <button
                  onClick={() => handleArchiveToggle(c)}
                  title={c.archived_at ? t("restore") : t("archive")}
                  className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1"
                >
                  {c.archived_at ? <ArchiveRestore className="w-3.5 h-3.5 text-emerald-300" /> : <Archive className="w-3.5 h-3.5 text-amber-300" />}
                  {c.archived_at ? t("restore") : t("archive")}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handlePay} className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white">{t("repayDebt")} — {payTarget.name}</h3>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder={t("amount")}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-4 gap-2">
              {(["cash", "wallet", "card", "instapay"] as const).map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setPayMethod(pm)}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    payMethod === pm ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#0b0f19] border-slate-700"
                  }`}
                >
                  {t(pm)}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setPayTarget(null)} className="flex-1 py-2 rounded-xl bg-slate-800">
                {t("cancel")}
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold">
                {t("confirm")}
              </button>
            </div>
          </form>
        </div>
      )}

      {ledgerCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white">{ledgerCustomer.name}</h3>
              <button onClick={() => setLedgerCustomer(null)} className="text-slate-400 hover:text-white text-sm">✕</button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {ledger.map((tx) => (
                <div key={tx.id} className="flex justify-between p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800">
                  <div>
                    <div className="font-bold text-slate-200">{tx.tx_type} ({tx.payment_method})</div>
                    <div className="text-slate-400">{formatDateTime(tx.created_at, lang)}</div>
                  </div>
                  <div className="font-bold text-cyan-300">{formatMoney(tx.amount, currency, lang)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
