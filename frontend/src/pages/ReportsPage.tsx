import { useEffect, useState } from "react";
import { BarChart3, Download, ShieldAlert } from "lucide-react";
import { apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { AuditLog, DeviceUtilization, Lang, ReportsSummary } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface ReportsPageProps {
  currency: string;
  lang: Lang;
}

export function ReportsPage({ currency, lang }: ReportsPageProps) {
  const t = getT(lang);
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [devicesUtil, setDevicesUtil] = useState<DeviceUtilization[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    Promise.all([
      apiFetch<ReportsSummary>("/api/v1/reports/summary"),
      apiFetch<DeviceUtilization[]>("/api/v1/reports/devices"),
      apiFetch<AuditLog[]>("/api/v1/reports/audit?limit=50"),
    ])
      .then(([s, d, a]) => {
        setSummary(s);
        setDevicesUtil(d);
        setAuditLogs(a);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-cyan-400" />
          {t("reportsTitle")}
        </h2>
        <a
          href="/api/v1/reports/export.csv"
          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5"
        >
          <Download className="w-4 h-4" />
          {t("exportCsv")}
        </a>
      </div>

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
    </div>
  );
}
