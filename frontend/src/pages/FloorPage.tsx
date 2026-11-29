import { useState } from "react";
import { Check, LayoutGrid, QrCode, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { DeviceCard } from "../components/DeviceCard";
import { DeviceQrModal } from "../components/DeviceQrModal";
import { ReceiptPrintModal } from "../components/ReceiptPrintModal";
import { SessionDetailModal } from "../components/SessionDetailModal";
import { StartSessionModal } from "../components/StartSessionModal";
import { getT } from "../i18n/translations";
import type {
  Customer,
  DeviceFloor,
  Lang,
  MenuItem,
  Order,
  RewardRule,
  SessionDetail,
  TenantInfo,
  User,
} from "../types";
import { formatMoney } from "../utils/format";

interface FloorPageProps {
  devices: DeviceFloor[];
  menuItems: MenuItem[];
  customers: Customer[];
  rewards: RewardRule[];
  pendingOrders: Order[];
  tenant: TenantInfo;
  user: User;
  lang: Lang;
  onRefresh: () => void;
}

export function FloorPage({
  devices,
  menuItems,
  customers,
  rewards,
  pendingOrders,
  tenant,
  user,
  lang,
  onRefresh,
}: FloorPageProps) {
  const t = getT(lang);
  const [filterType, setFilterType] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "available" | "occupied">("ALL");
  const [compact, setCompact] = useState(false);
  const [startTarget, setStartTarget] = useState<DeviceFloor | null>(null);
  const [manageTargetId, setManageTargetId] = useState<string | null>(null);
  const [qrTargetId, setQrTargetId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SessionDetail | null>(null);

  const manageTarget = devices.find((d) => d.id === manageTargetId && d.active_session) ?? null;
  const qrTarget = devices.find((d) => d.id === qrTargetId) ?? null;

  const occupiedCount = devices.filter((d) => d.status === "occupied").length;
  const availableCount = devices.filter((d) => d.status === "available").length;

  const deviceTypesPresent = Array.from(new Set(devices.map((d) => d.device_type)));
  const filtered = devices.filter((d) => {
    if (filterType !== "ALL" && d.device_type !== filterType) return false;
    if (statusFilter !== "ALL" && d.status !== statusFilter) return false;
    return true;
  });

  const handleConfirmPending = async (orderId: string) => {
    await apiFetch(`/api/v1/orders/${orderId}/confirm`, { method: "POST" });
    onRefresh();
  };

  const handleRejectPending = async (orderId: string) => {
    await apiFetch(`/api/v1/orders/${orderId}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason: "Rejected by cashier" }),
    });
    onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
          <div className="text-xs text-slate-400">{t("navFloor")}</div>
          <div className="text-2xl font-extrabold text-white mt-1">{devices.length}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[#131a2a] border border-emerald-500/30">
          <div className="text-xs text-emerald-300">{t("available")}</div>
          <div className="text-2xl font-extrabold text-emerald-400 mt-1">{availableCount}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[#131a2a] border border-amber-500/30">
          <div className="text-xs text-amber-300">{t("occupied")}</div>
          <div className="text-2xl font-extrabold text-amber-400 mt-1">{occupiedCount}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[#131a2a] border border-cyan-500/30">
          <div className="text-xs text-cyan-300">{t("pendingQrOrders")}</div>
          <div className="text-2xl font-extrabold text-cyan-400 mt-1">{pendingOrders.length}</div>
        </div>
      </div>

      {/* Pending QR Orders Confirmation Queue */}
      {pendingOrders.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/40 space-y-2.5">
          <div className="text-sm font-extrabold text-amber-300 flex items-center gap-2">
            <QrCode className="w-4 h-4" />
            {t("pendingQrOrders")} ({pendingOrders.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pendingOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-3 rounded-xl bg-[#0b0f1a] border border-slate-800 flex items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-white">
                    {ord.device_name || "Station"} • {formatMoney(ord.total_amount, tenant.currency, lang)}
                  </div>
                  <div className="text-slate-300">
                    {ord.items.map((i) => `${i.qty}× ${i.item_name_snapshot}`).join(", ")}
                  </div>
                  {ord.customer_note && <div className="text-amber-300">"{ord.customer_note}"</div>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => handleConfirmPending(ord.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t("confirmOrder")}
                  </button>
                  <button
                    onClick={() => handleRejectPending(ord.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-bold text-xs flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    {t("rejectOrder")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(["ALL", "available", "occupied"] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === st
                  ? "bg-emerald-500 text-slate-950 border-emerald-400"
                  : "bg-[#131a2a] text-slate-300 border-slate-800"
              }`}
            >
              {st === "ALL" ? t("all") : t(st)}
            </button>
          ))}
          <span className="mx-1 border-e border-slate-800" />
          {["ALL", ...deviceTypesPresent].map((type) => (
            <button
              key={type}
              onClick={() => setFilterType(type)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                filterType === type
                  ? "bg-cyan-500 text-slate-950 border-cyan-400"
                  : "bg-[#131a2a] text-slate-300 border-slate-800 hover:border-slate-600"
              }`}
            >
              {type === "ALL" ? t("all") : type}
            </button>
          ))}
        </div>

        <button
          onClick={() => setCompact((c) => !c)}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
            compact ? "bg-indigo-500/20 border-indigo-500 text-indigo-200" : "bg-[#131a2a] border-slate-800 text-slate-300"
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          {t("compactView")}
        </button>
      </div>

      {/* Device Grid */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${compact ? "lg:grid-cols-4 xl:grid-cols-5 gap-3" : "lg:grid-cols-3 xl:grid-cols-4 gap-4"}`}>
        {filtered.map((device) => (
          <DeviceCard
            key={device.id}
            device={device}
            currency={tenant.currency}
            lang={lang}
            onStart={setStartTarget}
            onManage={(d) => setManageTargetId(d.id)}
            onShowQr={(d) => setQrTargetId(d.id)}
          />
        ))}
      </div>

      {startTarget && (
        <StartSessionModal
          device={startTarget}
          customers={customers}
          currency={tenant.currency}
          lang={lang}
          onClose={() => setStartTarget(null)}
          onStarted={() => {
            setStartTarget(null);
            onRefresh();
          }}
        />
      )}

      {manageTarget && (
        <SessionDetailModal
          device={manageTarget}
          allDevices={devices}
          menuItems={menuItems}
          customers={customers}
          rewards={rewards}
          user={user}
          tenant={tenant}
          lang={lang}
          onClose={() => setManageTargetId(null)}
          onUpdated={onRefresh}
          onCheckedOut={(closedReceipt) => {
            setManageTargetId(null);
            setReceipt(closedReceipt);
            onRefresh();
          }}
        />
      )}

      {receipt && (
        <ReceiptPrintModal
          receipt={receipt}
          tenant={tenant}
          cashierName={user.name}
          lang={lang}
          onClose={() => setReceipt(null)}
        />
      )}

      {qrTarget && (
        <DeviceQrModal
          device={qrTarget}
          cafeName={tenant.name}
          userRole={user.role}
          lang={lang}
          onClose={() => setQrTargetId(null)}
          onRegenerated={onRefresh}
        />
      )}
    </div>
  );
}
