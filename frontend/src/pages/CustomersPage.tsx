import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, Loader2, Pencil, Plus, Search, Users, X } from "lucide-react";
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
  const [searchQuery, setSearchQuery] = useState("");
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [editTarget, setEditTarget] = useState<Customer | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);

  const [payTarget, setPayTarget] = useState<Customer | null>(null);
  const [payType, setPayType] = useState<"repayment" | "topup">("repayment");
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "wallet" | "card" | "instapay">("cash");
  const [payError, setPayError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);

  const [archiveBusyId, setArchiveBusyId] = useState<string | null>(null);
  const [archiveConfirmTarget, setArchiveConfirmTarget] = useState<Customer | null>(null);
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

  const activeCount = allCustomers.filter((c) => !c.archived_at).length;
  const archivedCount = allCustomers.filter((c) => Boolean(c.archived_at)).length;

  const visibleCustomers = allCustomers.filter((c) => {
    const matchesTab = subTab === "archived" ? Boolean(c.archived_at) : !c.archived_at;
    if (!matchesTab) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || (c.phone || "").toLowerCase().includes(q);
  });

  const validateCustomerFields = (): string | null => {
    if (name.trim().length < 2) {
      return lang === "ar" ? "يرجى إدخال اسم العميل (حرفين على الأقل)" : "Please enter customer name (at least 2 characters)";
    }
    const rawPhone = phone.trim();
    if (rawPhone) {
      const cleaned = rawPhone.replace(/[\s\-()]/g, "");
      if (!/^\+?\d{7,15}$/.test(cleaned)) {
        return lang === "ar"
          ? "رقم الهاتف غير صحيح (يجب أن يحتوي على 7 إلى 15 رقماً فقط)"
          : "Invalid phone number (must contain 7 to 15 digits only)";
      }
    }
    return null;
  };

  const handleSaveCustomer = async (e: FormEvent) => {
    e.preventDefault();
    const validationErr = validateCustomerFields();
    if (validationErr) {
      setModalError(validationErr);
      return;
    }
    setModalError(null);
    setAddBusy(true);
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim() || null,
        notes: notes.trim() || null,
      };
      if (editTarget) {
        await apiFetch(`/api/v1/customers/${editTarget.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch("/api/v1/customers", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      setName("");
      setPhone("");
      setNotes("");
      setEditTarget(null);
      setAddModalOpen(false);
      onRefresh();
      await loadAll();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setAddBusy(false);
    }
  };

  const handlePay = async (e: FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = Number(payAmount);
    if (!payAmount.trim() || !Number.isFinite(amt) || amt <= 0) {
      setPayError(lang === "ar" ? "يرجى إدخال مبلغ صحيح أكبر من صفر" : "Please enter a valid amount greater than 0");
      return;
    }
    setPayError(null);
    setPayBusy(true);
    try {
      await apiFetch(`/api/v1/customers/${payTarget.id}/pay`, {
        method: "POST",
        body: JSON.stringify({ tx_type: payType, payment_method: payMethod, amount: amt.toFixed(2) }),
      });
      setPayTarget(null);
      setPayAmount("");
      onRefresh();
      await loadAll();
    } catch (err) {
      setPayError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setPayBusy(false);
    }
  };

  const executeArchiveToggle = async (cust: Customer) => {
    setError(null);
    setArchiveBusyId(cust.id);
    try {
      const action = cust.archived_at ? "restore" : "archive";
      await apiFetch(`/api/v1/customers/${cust.id}/${action}`, { method: "POST" });
      setArchiveConfirmTarget(null);
      onRefresh();
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setArchiveBusyId(null);
    }
  };

  const handleArchiveToggle = (cust: Customer) => {
    if (!cust.archived_at && Number(cust.balance) !== 0) {
      setArchiveConfirmTarget(cust);
      return;
    }
    executeArchiveToggle(cust);
  };

  const formatTxType = (txType: string) => {
    if (txType === "repayment") return t("txRepayment");
    if (txType === "topup") return t("txTopup");
    if (txType === "session_credit") return t("txSessionCredit");
    if (txType === "credit_reversal") return t("txCreditReversal");
    return txType;
  };

  const formatPayMethod = (pm: string) => {
    if (pm === "cash" || pm === "wallet" || pm === "card" || pm === "instapay" || pm === "credit") {
      return t(pm);
    }
    return pm;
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
        <button
          type="button"
          onClick={() => {
            setEditTarget(null);
            setName("");
            setPhone("");
            setNotes("");
            setModalError(null);
            setAddModalOpen(true);
          }}
          className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs flex items-center gap-1"
        >
          <Plus className="w-4 h-4" />
          {t("addCustomer")}
        </button>
      </div>

      {/* KPI & Sub-tab + Search */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
          <div className="text-xs text-slate-400">{t("activeTab")}</div>
          <div className="text-2xl font-extrabold text-emerald-400 mt-1">{activeCount}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
          <div className="text-xs text-slate-400">{t("archivedTab")}</div>
          <div className="text-2xl font-extrabold text-slate-300 mt-1">{archivedCount}</div>
        </div>
        <div className="col-span-2 p-4 rounded-2xl bg-[#131a2a] border border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSubTab("active")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
                subTab === "active"
                  ? "bg-cyan-500 text-slate-950 border-cyan-400"
                  : "bg-[#0b0f19] border-slate-700 text-slate-300"
              }`}
            >
              {t("activeTab")} ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("archived")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
                subTab === "archived"
                  ? "bg-cyan-500 text-slate-950 border-cyan-400"
                  : "bg-[#0b0f19] border-slate-700 text-slate-300"
              }`}
            >
              {t("archivedTab")} ({archivedCount})
            </button>
          </div>
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("selectCustomer")}
              className="w-full ps-8 pe-3 py-1.5 bg-[#0b0f19] border border-slate-700 rounded-xl text-xs"
            />
          </div>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/15 text-rose-300 text-sm">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleCustomers.map((c) => {
          const bal = Number(c.balance);
          return (
            <div key={c.id} className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800 space-y-3">
              <div className="flex justify-between items-start">
                <div>
                  <div className="font-bold text-white">{c.name}</div>
                  <div className="text-xs text-slate-400">{c.phone || "—"}</div>
                  {c.notes && <div className="text-[11px] text-slate-500 mt-0.5">{c.notes}</div>}
                </div>
                <div className={`font-extrabold text-sm ${bal < 0 ? "text-rose-400" : bal > 0 ? "text-emerald-400" : "text-slate-300"}`}>
                  {formatMoney(c.balance, currency, lang)}
                  <div className="text-[10px] text-end">
                    {bal < 0 ? t("debtLabel") : bal > 0 ? t("creditLabel") : ""}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {!c.archived_at && (
                  <button
                    onClick={() => {
                      setPayTarget(c);
                      setPayType(Number(c.balance) < 0 ? "repayment" : "topup");
                      setPayAmount("");
                      setPayError(null);
                    }}
                    className="flex-1 py-2 px-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-bold"
                  >
                    {t("repayDebt")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditTarget(c);
                    setName(c.name);
                    setPhone(c.phone || "");
                    setNotes(c.notes || "");
                    setModalError(null);
                    setAddModalOpen(true);
                  }}
                  title={t("editLabel")}
                  className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5 text-cyan-300" />
                  {t("editLabel")}
                </button>
                <button
                  onClick={() => openLedger(c)}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  {t("ledger")}
                </button>
                <button
                  disabled={archiveBusyId === c.id}
                  onClick={() => handleArchiveToggle(c)}
                  title={c.archived_at ? t("restore") : t("archive")}
                  className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 text-xs font-semibold flex items-center gap-1"
                >
                  {archiveBusyId === c.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : c.archived_at ? (
                    <ArchiveRestore className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <Archive className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  {c.archived_at ? t("restore") : t("archive")}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Customer Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form noValidate onSubmit={handleSaveCustomer} className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white">{editTarget ? `${t("editLabel")} — ${editTarget.name}` : t("addCustomer")}</h3>
              <button
                type="button"
                onClick={() => {
                  setAddModalOpen(false);
                  setEditTarget(null);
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
            <input
              placeholder={lang === "ar" ? "اسم العميل" : "Name"}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (modalError) setModalError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <input
              type="tel"
              placeholder={lang === "ar" ? "رقم الهاتف (مثال: 01012345678)" : "Phone (e.g. 01012345678)"}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                if (modalError) setModalError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <textarea
              rows={2}
              placeholder={t("notes")}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAddModalOpen(false);
                  setEditTarget(null);
                  setModalError(null);
                }}
                className="flex-1 py-2 rounded-xl bg-slate-800 text-xs font-bold"
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={addBusy}
                className="flex-1 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5"
              >
                {addBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("save")}
              </button>
            </div>
          </form>
        </div>
      )}

      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form noValidate onSubmit={handlePay} className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white">{t("repayDebt")} — {payTarget.name}</h3>
            {payError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                {payError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPayType("repayment")}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  payType === "repayment" ? "bg-emerald-500 text-slate-950 border-emerald-400" : "bg-[#0b0f19] border-slate-700 text-slate-300"
                }`}
              >
                {t("txRepayment")}
              </button>
              <button
                type="button"
                onClick={() => setPayType("topup")}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  payType === "topup" ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#0b0f19] border-slate-700 text-slate-300"
                }`}
              >
                {t("txTopup")}
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder={t("amount")}
              value={payAmount}
              onChange={(e) => {
                setPayAmount(e.target.value);
                if (payError) setPayError(null);
              }}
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
              <button
                type="button"
                onClick={() => {
                  setPayTarget(null);
                  setPayError(null);
                }}
                className="flex-1 py-2 rounded-xl bg-slate-800"
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={payBusy}
                className="flex-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold inline-flex items-center justify-center gap-1.5"
              >
                {payBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("confirm")}
              </button>
            </div>
          </form>
        </div>
      )}

      {archiveConfirmTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131a2a] border border-amber-500/40 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-amber-300">
              {t("archive")} — {archiveConfirmTarget.name}
            </h3>
            <p className="text-xs text-slate-200 leading-relaxed">
              {lang === "ar"
                ? `تنبيه: هذا العميل لديه رصيد حالي (${formatMoney(archiveConfirmTarget.balance, currency, lang)} — ${
                    Number(archiveConfirmTarget.balance) < 0 ? t("debtLabel") : t("creditLabel")
                  }). هل تريد المتابعة وأرشفته؟`
                : `Warning: This customer has a non-zero balance (${formatMoney(archiveConfirmTarget.balance, currency, lang)} — ${
                    Number(archiveConfirmTarget.balance) < 0 ? t("debtLabel") : t("creditLabel")
                  }). Archive anyway?`}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setArchiveConfirmTarget(null)}
                className="flex-1 py-2 rounded-xl bg-slate-800 text-xs font-bold"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                disabled={archiveBusyId === archiveConfirmTarget.id}
                onClick={() => executeArchiveToggle(archiveConfirmTarget)}
                className="flex-1 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                {archiveBusyId === archiveConfirmTarget.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {ledgerCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white">{t("ledger")} — {ledgerCustomer.name}</h3>
              <button onClick={() => setLedgerCustomer(null)} className="text-slate-400 hover:text-white text-sm">✕</button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {ledger.map((tx) => (
                <div key={tx.id} className="flex justify-between p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800">
                  <div>
                    <div className="font-bold text-slate-200">
                      {formatTxType(tx.tx_type)} ({formatPayMethod(tx.payment_method)})
                    </div>
                    <div className="text-slate-400">{formatDateTime(tx.created_at, lang)}</div>
                    {tx.notes && <div className="text-slate-500 mt-0.5">{tx.notes}</div>}
                  </div>
                  <div className="font-bold text-cyan-300">{formatMoney(tx.amount, currency, lang)}</div>
                </div>
              ))}
              {ledger.length === 0 && <div className="text-center text-slate-500 py-4">—</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
