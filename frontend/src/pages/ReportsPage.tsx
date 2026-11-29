import { useCallback, useEffect, useState } from "react";
import { Ban, BarChart3, Download, FileSpreadsheet, ReceiptText, Search, ShieldAlert } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { AuditLog, DeviceUtilization, Invoice, Lang, ReportsSummary } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface ReportsPageProps {
  currency: string;
  lang: Lang;
}

export function ReportsPage({ currency, lang }: ReportsPageProps) {
  const t = getT(lang);
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [devicesUtil, setDevicesUtil] = useState<DeviceUtilization[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [s, d, inv, a] = await Promise.all([
        apiFetch<ReportsSummary>("/api/v1/reports/summary"),
        apiFetch<DeviceUtilization[]>("/api/v1/reports/devices"),
        apiFetch<Invoice[]>("/api/v1/invoices"),
        apiFetch<AuditLog[]>("/api/v1/reports/audit?limit=50"),
      ]);
      setSummary(s);
      setDevicesUtil(d);
      setInvoices(inv);
      setAuditLogs(a);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCancelInvoice = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    setError(null);
    try {
      await apiFetch(`/api/v1/invoices/${cancelTarget.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: cancelReason }),
      });
      setCancelTarget(null);
      setCancelReason("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-cyan-400" />
          {t("reportsTitle")}
        </h2>
        <div className="flex flex-wrap gap-2">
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

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
            <div className="text-xs text-slate-400">{t("gamingRevenue")}</div>
            <div className="text-xl font-extrabold text-cyan-300 mt-1">{formatMoney(summary.gaming_revenue, currency, lang)}</div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
            <div className="text-xs text-slate-400">{t("cafeteriaRevenue")}</div>
            <div className="text-xl font-extrabold text-amber-300 mt-1">{formatMoney(summary.cafeteria_revenue, currency, lang)}</div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
            <div className="text-xs text-slate-400">{t("cogs")} + {t("expenses")}</div>
            <div className="text-xl font-extrabold text-rose-400 mt-1">
              {formatMoney(Number(summary.cafeteria_cogs) + Number(summary.expenses_total), currency, lang)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-[#131a2a] border border-emerald-500/40">
            <div className="text-xs text-emerald-300">{t("netProfit")}</div>
            <div className="text-xl font-extrabold text-emerald-400 mt-1">{formatMoney(summary.net_profit, currency, lang)}</div>
          </div>
        </div>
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
              <th className="py-2 text-start">Cashier</th>
              <th className="py-2 text-start">Payments</th>
              <th className="py-2 text-start">Total</th>
              <th className="py-2 text-start">Status</th>
              <th className="py-2 text-start">Time</th>
              <th className="py-2 text-end">Action</th>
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
                        {p.method}: {formatMoney(p.amount, currency, lang)}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="py-2.5 font-extrabold text-white">{formatMoney(inv.total, currency, lang)}</td>
                <td className="py-2.5">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      inv.status === "CANCELLED"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {inv.status}
                  </span>
                </td>
                <td className="py-2.5 text-slate-400">{formatDateTime(inv.created_at, lang)}</td>
                <td className="py-2.5 text-end">
                  {inv.status !== "CANCELLED" && (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(inv)}
                      className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Ban className="w-3 h-3" />
                      {t("cancel")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Device Utilization */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 overflow-x-auto">
        <h3 className="font-bold text-white mb-3">{t("navFloor")}</h3>
        <table className="w-full text-xs text-start">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-2 text-start">Device</th>
              <th className="py-2 text-start">Type</th>
              <th className="py-2 text-start">Sessions</th>
              <th className="py-2 text-start">Minutes</th>
              <th className="py-2 text-start">{t("gamingRevenue")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {devicesUtil.map((d) => (
              <tr key={d.device_id}>
                <td className="py-2.5 font-bold text-white">{d.device_name}</td>
                <td className="py-2.5">{d.device_type}</td>
                <td className="py-2.5">{d.sessions_count}</td>
                <td className="py-2.5">{d.total_minutes}</td>
                <td className="py-2.5 font-bold text-cyan-300">{formatMoney(d.gaming_revenue, currency, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
              <th className="py-2 text-start">Actor</th>
              <th className="py-2 text-start">Action</th>
              <th className="py-2 text-start">Entity</th>
              <th className="py-2 text-start">Reason</th>
              <th className="py-2 text-start">Time</th>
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

      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white">{cancelTarget.invoice_number} — {t("cancel")}</h3>
            <input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={t("voidReason")}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="flex-1 py-2 rounded-xl bg-slate-800 text-xs font-bold"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={handleCancelInvoice}
                className="flex-1 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold"
              >
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
