import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  BarChart3,
  Download,
  Eye,
  FileSpreadsheet,
  Gamepad2,
  Loader2,
  Package,
  Printer,
  ReceiptText,
  RotateCcw,
  Search,
  ShieldAlert,
  TrendingUp,
  X,
} from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type {
  AuditLog,
  DeviceUtilization,
  Invoice,
  InvoiceDetail,
  Lang,
  ProductProfitabilityRow,
  PurchaseNeedRow,
  ReportsSummary,
  Shift,
} from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface ReportsPageProps {
  currency: string;
  lang: Lang;
  onRefresh?: () => void | Promise<void>;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ReportsPage({ currency, lang, onRefresh }: ReportsPageProps) {
  const t = getT(lang);
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);
  const [shiftId, setShiftId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [shifts, setShifts] = useState<Shift[]>([]);

  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [devicesUtil, setDevicesUtil] = useState<DeviceUtilization[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [profitability, setProfitability] = useState<ProductProfitabilityRow[]>([]);
  const [purchaseNeeds, setPurchaseNeeds] = useState<PurchaseNeedRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [viewInvoice, setViewInvoice] = useState<InvoiceDetail | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [selectedDevUtil, setSelectedDevUtil] = useState<DeviceUtilization | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(
    async (fDate = fromDate, tDate = toDate, sId = shiftId, pm = paymentMethod) => {
      try {
        const qsBase = new URLSearchParams();
        if (fDate) qsBase.set("from_date", fDate);
        if (tDate) qsBase.set("to_date", tDate);

        const qsSummary = new URLSearchParams(qsBase);
        if (sId) qsSummary.set("shift_id", sId);
        if (pm) qsSummary.set("payment_method", pm);

        const [s, d, inv, prof, needs, a, shList] = await Promise.all([
          apiFetch<ReportsSummary>(`/api/v1/reports/summary?${qsSummary.toString()}`),
          apiFetch<DeviceUtilization[]>(`/api/v1/reports/devices?${qsBase.toString()}`),
          apiFetch<Invoice[]>(`/api/v1/invoices?${qsSummary.toString()}`),
          apiFetch<ProductProfitabilityRow[]>(`/api/v1/reports/product-profitability?${qsBase.toString()}`),
          apiFetch<PurchaseNeedRow[]>(`/api/v1/reports/purchase-needs?${qsBase.toString()}`),
          apiFetch<AuditLog[]>("/api/v1/reports/audit?limit=50"),
          apiFetch<Shift[]>("/api/v1/shifts/history?limit=30").catch(() => []),
        ]);
        setSummary(s);
        setDevicesUtil(d);
        setInvoices(inv);
        setProfitability(prof);
        setPurchaseNeeds(needs);
        setAuditLogs(a);
        setShifts(shList);
      } catch {
        // ignore
      }
    },
    [fromDate, toDate, shiftId, paymentMethod],
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleResetFilters = () => {
    const today = todayIso();
    setFromDate(today);
    setToDate(today);
    setShiftId("");
    setPaymentMethod("");
    loadAll(today, today, "", "");
  };

  const handleOpenInvoice = async (invId: string) => {
    setError(null);
    try {
      const detail = await apiFetch<InvoiceDetail>(`/api/v1/invoices/${invId}`);
      setViewInvoice(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed to load invoice");
    }
  };

  const handleCancelInvoice = async () => {
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 2) {
      setCancelError(
        lang === "ar"
          ? "يرجى كتابة سبب الإلغاء (حرفين على الأقل)"
          : "Please enter a cancellation reason (at least 2 characters)",
      );
      return;
    }
    setCancelError(null);
    setError(null);
    setCancelBusy(true);
    try {
      await apiFetch(`/api/v1/invoices/${cancelTarget.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      setCancelTarget(null);
      setCancelReason("");
      await loadAll();
      await onRefresh?.();
    } catch (err) {
      setCancelError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setCancelBusy(false);
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    const q = invoiceQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      inv.invoice_number.toLowerCase().includes(q) ||
      inv.cashier_name.toLowerCase().includes(q) ||
      inv.invoice_type.toLowerCase().includes(q)
    );
  });

  const nonCashTotal = summary
    ? Number(summary.payment_split.card ?? 0) +
      Number(summary.payment_split.wallet ?? 0) +
      Number(summary.payment_split.instapay ?? 0)
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-cyan-400" />
          {t("reportsTitle")}
        </h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedDevUtil(devicesUtil[0] ?? null);
              setDeviceModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs inline-flex items-center gap-1.5 border border-slate-700"
          >
            <Gamepad2 className="w-4 h-4 text-cyan-400" />
            {t("deviceReports")}
          </button>
          <a
            href="/api/v1/reports/export.xlsx"
            className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {t("exportExcel")}
          </a>
          <a
            href="/api/v1/reports/export.csv"
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            {t("exportCsv")}
          </a>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 grid grid-cols-2 md:grid-cols-6 gap-2.5 items-end text-xs">
        <div>
          <label className="text-[10px] uppercase text-slate-400 block mb-1">{t("fromDateLabel")}</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-1.5"
          />
        </div>
        <div>
          <label className="text-[10px] uppercase text-slate-400 block mb-1">{t("toDateLabel")}</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-1.5"
          />
        </div>
        <div>
          <label className="text-[10px] uppercase text-slate-400 block mb-1">{t("shiftLabel")}</label>
          <select
            value={shiftId}
            onChange={(e) => setShiftId(e.target.value)}
            className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-1.5"
          >
            <option value="">{t("allShifts")}</option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.cashier_name} ({formatDateTime(s.opened_at, lang)})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[10px] uppercase text-slate-400 block mb-1">{t("paymentMethod")}</label>
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-1.5"
          >
            <option value="">{t("all")}</option>
            <option value="cash">{t("cash")}</option>
            <option value="card">{t("card")}</option>
            <option value="wallet">{t("wallet")}</option>
            <option value="instapay">{t("instapay")}</option>
            <option value="credit">{t("credit")}</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => loadAll()}
          className="py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
        >
          {t("confirm")}
        </button>
        <button
          type="button"
          onClick={handleResetFilters}
          className="py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold inline-flex items-center justify-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t("resetFilters")}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      {/* 5 KPI Cards */}
      {summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 stagger-grid">
            <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-emerald-500/40">
              <div className="text-[11px] uppercase text-emerald-300">{t("netProfit")}</div>
              <div className="text-xl font-extrabold text-emerald-400 mt-1">{formatMoney(summary.net_profit, currency, lang)}</div>
            </div>
            <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
              <div className="text-[11px] uppercase text-slate-400">{t("gamingRevenue")}</div>
              <div className="text-xl font-extrabold text-cyan-300 mt-1">{formatMoney(summary.gaming_revenue, currency, lang)}</div>
            </div>
            <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
              <div className="text-[11px] uppercase text-slate-400">{t("cafeteriaRevenue")}</div>
              <div className="text-xl font-extrabold text-amber-300 mt-1">{formatMoney(summary.cafeteria_revenue, currency, lang)}</div>
            </div>
            <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
              <div className="text-[11px] uppercase text-slate-400">{t("incomeLabel")}</div>
              <div className="text-xl font-extrabold text-emerald-300 mt-1">+{formatMoney(summary.other_income, currency, lang)}</div>
            </div>
            <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
              <div className="text-[11px] uppercase text-slate-400">{t("cogs")} + {t("expenses")}</div>
              <div className="text-xl font-extrabold text-rose-400 mt-1">
                -{formatMoney(Number(summary.cafeteria_cogs) + Number(summary.expenses_total), currency, lang)}
              </div>
            </div>
          </div>

          {/* Collection by payment method */}
          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase text-slate-400">{t("collectionByPayment")}</h3>
            {(() => {
              const cashVal = Number(summary.payment_split.cash ?? 0);
              const cardVal = Number(summary.payment_split.card ?? 0);
              const walletVal = Number(summary.payment_split.wallet ?? 0);
              const instapayVal = Number(summary.payment_split.instapay ?? 0);
              const totalCollected = Math.max(0.01, cashVal + cardVal + walletVal + instapayVal);
              const pct = (val: number) => `${Math.min(100, Math.round((val / totalCollected) * 100))}%`;
              return (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs stagger-grid">
                  <div className="kpi-card p-3 rounded-xl bg-[#0b0f19] border border-slate-800">
                    <div className="text-slate-400">{t("cash")}</div>
                    <div className="text-base font-extrabold text-emerald-400 mt-0.5">
                      {formatMoney(summary.payment_split.cash ?? "0.00", currency, lang)}
                    </div>
                    <div className="h-1 rounded-full bg-slate-800 overflow-hidden mt-2">
                      <div className="h-full bg-emerald-400 transition-all duration-700 ease-out" style={{ width: pct(cashVal) }} />
                    </div>
                  </div>
                  <div className="kpi-card p-3 rounded-xl bg-[#0b0f19] border border-slate-800">
                    <div className="text-slate-400">{t("card")}</div>
                    <div className="text-base font-extrabold text-white mt-0.5">
                      {formatMoney(summary.payment_split.card ?? "0.00", currency, lang)}
                    </div>
                    <div className="h-1 rounded-full bg-slate-800 overflow-hidden mt-2">
                      <div className="h-full bg-cyan-400 transition-all duration-700 ease-out" style={{ width: pct(cardVal) }} />
                    </div>
                  </div>
                  <div className="kpi-card p-3 rounded-xl bg-[#0b0f19] border border-slate-800">
                    <div className="text-slate-400">{t("wallet")}</div>
                    <div className="text-base font-extrabold text-white mt-0.5">
                      {formatMoney(summary.payment_split.wallet ?? "0.00", currency, lang)}
                    </div>
                    <div className="h-1 rounded-full bg-slate-800 overflow-hidden mt-2">
                      <div className="h-full bg-indigo-400 transition-all duration-700 ease-out" style={{ width: pct(walletVal) }} />
                    </div>
                  </div>
                  <div className="kpi-card p-3 rounded-xl bg-[#0b0f19] border border-slate-800">
                    <div className="text-slate-400">{t("instapay")}</div>
                    <div className="text-base font-extrabold text-fuchsia-300 mt-0.5">
                      {formatMoney(summary.payment_split.instapay ?? "0.00", currency, lang)}
                    </div>
                    <div className="h-1 rounded-full bg-slate-800 overflow-hidden mt-2">
                      <div className="h-full bg-fuchsia-400 transition-all duration-700 ease-out" style={{ width: pct(instapayVal) }} />
                    </div>
                  </div>
                  <div className="kpi-card p-3 rounded-xl bg-[#0b0f19] border border-cyan-500/30">
                    <div className="text-cyan-300">{t("nonCashTotal")}</div>
                    <div className="text-base font-extrabold text-cyan-300 mt-0.5">
                      {formatMoney(nonCashTotal.toFixed(2), currency, lang)}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </>
      )}

      {/* Invoices Explorer (SES- / CAF-) */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3 overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-white flex items-center gap-2">
            <ReceiptText className="w-4 h-4 text-cyan-400" />
            {t("invoicesTitle")}
          </h3>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute top-2.5 start-3" />
            <input
              value={invoiceQuery}
              onChange={(e) => setInvoiceQuery(e.target.value)}
              placeholder="SES- / CAF- ..."
              className="ps-8 pe-3 py-1.5 bg-[#0b0f19] border border-slate-700 rounded-xl text-xs"
            />
          </div>
        </div>
        <table className="w-full text-xs text-start">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-2 text-start">#</th>
              <th className="py-2 text-start">{t("colCashier")}</th>
              <th className="py-2 text-start">{t("colPayments")}</th>
              <th className="py-2 text-start">{t("colTotal")}</th>
              <th className="py-2 text-start">{t("colStatus")}</th>
              <th className="py-2 text-start">{t("colTime")}</th>
              <th className="py-2 text-end">{t("colActions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filteredInvoices.slice(0, 50).map((inv) => (
              <tr key={inv.id}>
                <td className="py-2.5 font-mono font-bold text-cyan-300">{inv.invoice_number}</td>
                <td className="py-2.5 text-slate-200">{inv.cashier_name}</td>
                <td className="py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {inv.payments.map((p, idx) => (
                      <span key={idx} className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-200">
                        {p.method === "cash" || p.method === "card" || p.method === "wallet" || p.method === "instapay" || p.method === "credit" ? t(p.method) : p.method}:{" "}
                        {formatMoney(p.amount, currency, lang)}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="py-2.5 font-extrabold text-white">{formatMoney(inv.total, currency, lang)}</td>
                <td className="py-2.5">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      inv.status === "CANCELLED" ? "bg-rose-500/20 text-rose-300" : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {inv.status === "CANCELLED" ? t("statusCancelled") : t("statusCompleted")}
                  </span>
                </td>
                <td className="py-2.5 text-slate-400">{formatDateTime(inv.created_at, lang)}</td>
                <td className="py-2.5 text-end">
                  <div className="inline-flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenInvoice(inv.id)}
                      className="px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      {t("viewInvoice")}
                    </button>
                    {inv.status !== "CANCELLED" && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTarget(inv);
                          setCancelReason("");
                          setCancelError(null);
                        }}
                        className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Ban className="w-3 h-3" />
                        {t("cancel")}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Product Profitability & Purchase Needs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-white flex items-center gap-2 text-sm">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              {t("productProfitability")}
            </h3>
            <a
              href={`/api/v1/reports/product-profitability.csv?from_date=${fromDate}&to_date=${toDate}`}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              CSV
            </a>
          </div>
          {profitability.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">{t("noSalesPeriod")}</div>
          ) : (
            <table className="w-full text-xs text-start">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-1.5 text-start">{t("colItem")}</th>
                  <th className="py-1.5 text-start">{t("colQty")}</th>
                  <th className="py-1.5 text-start">{t("revenueShort")}</th>
                  <th className="py-1.5 text-start">{t("cogs")}</th>
                  <th className="py-1.5 text-start">{t("profitLabel")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {profitability.map((r) => (
                  <tr key={r.menu_item_id}>
                    <td className="py-2 font-semibold text-white">{lang === "ar" ? r.name_ar : r.name_en}</td>
                    <td className="py-2">{r.qty_sold}</td>
                    <td className="py-2">{formatMoney(r.revenue, currency, lang)}</td>
                    <td className="py-2 text-rose-300">{formatMoney(r.cogs, currency, lang)}</td>
                    <td className="py-2 font-bold text-emerald-400">{formatMoney(r.net_profit, currency, lang)} ({r.margin_pct}%)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-white flex items-center gap-2 text-sm">
              <Package className="w-4 h-4 text-amber-400" />
              {t("purchaseNeeds")}
            </h3>
            <a
              href={`/api/v1/reports/purchase-needs.csv?from_date=${fromDate}&to_date=${toDate}`}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              CSV
            </a>
          </div>
          {purchaseNeeds.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">{t("noConsumptionPeriod")}</div>
          ) : (
            <table className="w-full text-xs text-start">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-1.5 text-start">{t("materialLabel")}</th>
                  <th className="py-1.5 text-start">{t("usedLabel")}</th>
                  <th className="py-1.5 text-start">{t("inStockLabel")}</th>
                  <th className="py-1.5 text-start">{t("reorderLabel")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {purchaseNeeds.map((n) => (
                  <tr key={n.inventory_item_id}>
                    <td className="py-2 font-semibold text-white">{lang === "ar" ? n.name_ar : n.name_en}</td>
                    <td className="py-2">{n.consumed_qty} {n.unit}</td>
                    <td className="py-2 text-slate-400">{n.current_qty} {n.unit}</td>
                    <td className="py-2 font-bold text-amber-300">{n.suggested_reorder_qty} {n.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Immutable Audit Log */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 overflow-x-auto">
        <h3 className="font-bold text-white mb-3 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-400" />
          {t("auditLog")}
        </h3>
        <table className="w-full text-xs text-start">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-2 text-start">{t("colActor")}</th>
              <th className="py-2 text-start">{t("colAction")}</th>
              <th className="py-2 text-start">{t("colEntity")}</th>
              <th className="py-2 text-start">{t("colReason")}</th>
              <th className="py-2 text-start">{t("colTime")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {auditLogs.map((log) => (
              <tr key={log.id}>
                <td className="py-2.5 font-semibold text-white">{log.actor_name}</td>
                <td className="py-2.5 font-mono text-amber-300">{log.action}</td>
                <td className="py-2.5 text-slate-400">{log.entity_type}</td>
                <td className="py-2.5 text-slate-300">{log.reason || "—"}</td>
                <td className="py-2.5 text-slate-400">{formatDateTime(log.created_at, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* View Invoice Detail Modal */}
      {viewInvoice && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex justify-between items-start border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-white font-mono">{viewInvoice.invoice_number}</h3>
                <p className="text-xs text-slate-400">
                  {viewInvoice.invoice_type} • {formatDateTime(viewInvoice.created_at, lang)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-xs font-bold ${
                    viewInvoice.status === "CANCELLED"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-emerald-500/20 text-emerald-300"
                  }`}
                >
                  {viewInvoice.status === "CANCELLED" ? t("statusCancelled") : t("statusCompleted")}
                </span>
                <button onClick={() => setViewInvoice(null)} className="text-slate-400 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs bg-[#0b0f19] p-3 rounded-xl border border-slate-800">
              <div>
                <span className="text-slate-400 block">{t("colCashier")}</span>
                <span className="font-bold text-white">{viewInvoice.cashier_name}</span>
              </div>
              {viewInvoice.device_name && (
                <div>
                  <span className="text-slate-400 block">{t("deviceLabel")}</span>
                  <span className="font-bold text-white">{viewInvoice.device_name} ({viewInvoice.device_type})</span>
                </div>
              )}
              {viewInvoice.customer_name && (
                <div>
                  <span className="text-slate-400 block">{t("customerLabel")}</span>
                  <span className="font-bold text-white">{viewInvoice.customer_name}</span>
                </div>
              )}
              {viewInvoice.session_minutes !== null && viewInvoice.session_minutes !== undefined && (
                <div>
                  <span className="text-slate-400 block">{t("durationLabel")}</span>
                  <span className="font-bold text-cyan-300">{viewInvoice.session_minutes} {t("minutes")}</span>
                </div>
              )}
            </div>

            <div className="max-h-48 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-1.5 text-start">{t("colItem")}</th>
                    <th className="py-1.5 text-start">{t("colQty")}</th>
                    <th className="py-1.5 text-start">{t("priceLabel")}</th>
                    <th className="py-1.5 text-end">{t("colTotal")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {viewInvoice.line_items.map((li, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 text-white font-semibold">{li.label}</td>
                      <td className="py-1.5 text-slate-300">{li.qty}</td>
                      <td className="py-1.5 text-slate-300">{formatMoney(li.unit_price, currency, lang)}</td>
                      <td className="py-1.5 text-end font-bold text-cyan-300">{formatMoney(li.total, currency, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-1 text-xs border-t border-slate-800 pt-3">
              <div className="flex justify-between text-slate-400">
                <span>{t("beforeDiscount")}</span>
                <span>{formatMoney(viewInvoice.subtotal_before_discount, currency, lang)}</span>
              </div>
              {Number(viewInvoice.discount_amount) > 0 && (
                <div className="flex justify-between text-amber-300">
                  <span>{t("discount")}</span>
                  <span>-{formatMoney(viewInvoice.discount_amount, currency, lang)}</span>
                </div>
              )}
              {Number(viewInvoice.service_charge) > 0 && (
                <div className="flex justify-between text-slate-300">
                  <span>{t("serviceCharge")}</span>
                  <span>+{formatMoney(viewInvoice.service_charge, currency, lang)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold text-cyan-300 pt-1">
                <span>{t("grandTotal")}</span>
                <span>{formatMoney(viewInvoice.total, currency, lang)}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-2">
                {viewInvoice.payments.map((p, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-slate-800 text-[11px] text-slate-200">
                    {p.method}: {formatMoney(p.amount, currency, lang)}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                {t("printReceipt")}
              </button>
              <button
                type="button"
                onClick={() => setViewInvoice(null)}
                className="flex-1 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-extrabold"
              >
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Device Reports Modal */}
      {deviceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-cyan-400" />
                {t("deviceReports")}
              </h3>
              <button onClick={() => setDeviceModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto text-xs">
              {devicesUtil.map((d) => (
                <button
                  key={d.device_id}
                  type="button"
                  onClick={() => setSelectedDevUtil(d)}
                  className={`p-3 rounded-xl border text-start transition ${
                    selectedDevUtil?.device_id === d.device_id
                      ? "bg-cyan-500/20 border-cyan-400 text-white"
                      : "bg-[#0b0f19] border-slate-800 text-slate-300"
                  }`}
                >
                  <div className="font-bold">{d.device_name}</div>
                  <div className="text-[11px] text-slate-400">{d.device_type}</div>
                </button>
              ))}
            </div>
            {selectedDevUtil && (
              <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-slate-400">{t("sessionsLabel")}</div>
                  <div className="text-lg font-extrabold text-white">{selectedDevUtil.sessions_count}</div>
                </div>
                <div>
                  <div className="text-slate-400">{t("minutes")}</div>
                  <div className="text-lg font-extrabold text-amber-300">{selectedDevUtil.total_minutes}</div>
                </div>
                <div>
                  <div className="text-slate-400">{t("gamingRevenue")}</div>
                  <div className="text-lg font-extrabold text-cyan-300">{formatMoney(selectedDevUtil.gaming_revenue, currency, lang)}</div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white">{cancelTarget.invoice_number} — {t("cancel")}</h3>
            {cancelError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                {cancelError}
              </div>
            )}
            <input
              value={cancelReason}
              onChange={(e) => {
                setCancelReason(e.target.value);
                if (cancelError) setCancelError(null);
              }}
              placeholder={t("voidReason")}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setCancelTarget(null);
                  setCancelError(null);
                }}
                className="flex-1 py-2 rounded-xl bg-slate-800 text-xs font-bold"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                disabled={cancelBusy}
                onClick={handleCancelInvoice}
                className="flex-1 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                {cancelBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
