import { useState } from "react";
import { Check, Clock, LayoutGrid, Loader2, QrCode, Search, UserPlus, X } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { AnimatedNumber } from "../components/AnimatedNumber";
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
  ShiftBrief,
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
  activeShift?: ShiftBrief | null;
  tenant: TenantInfo;
  user: User;
  lang: Lang;
  onRefresh: () => void | Promise<void>;
}

export function FloorPage({
  devices,
  menuItems,
  customers,
  rewards,
  pendingOrders,
  activeShift,
  tenant,
  user,
  lang,
  onRefresh,
}: FloorPageProps) {
  const t = getT(lang);
  const [filterType, setFilterType] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "available" | "occupied">("ALL");
  const [compact, setCompact] = useState(false);
  const [floorError, setFloorError] = useState<string | null>(null);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [pendingBusyId, setPendingBusyId] = useState<string | null>(null);

  const [startTarget, setStartTarget] = useState<DeviceFloor | null>(null);
  const [timedTarget, setTimedTarget] = useState<DeviceFloor | null>(null);
  const [timedMode, setTimedMode] = useState<"single" | "multi">("single");
  const [timedMinutes, setTimedMinutes] = useState<string>("60");
  const [timedBusy, setTimedBusy] = useState(false);
  const [timedError, setTimedError] = useState<string | null>(null);

  const [custTarget, setCustTarget] = useState<DeviceFloor | null>(null);
  const [custSearch, setCustSearch] = useState("");
  const [custBusy, setCustBusy] = useState(false);

  const [manageTargetId, setManageTargetId] = useState<string | null>(null);
  const [qrTargetId, setQrTargetId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SessionDetail | null>(null);

  const manageTarget = devices.find((d) => d.id === manageTargetId && d.active_session) ?? null;
  const qrTarget = devices.find((d) => d.id === qrTargetId) ?? null;

  const occupiedCount = devices.filter((d) => d.status === "occupied").length;
  const availableCount = devices.filter((d) => d.status === "available").length;

  const deviceTypesPresent = Array.from(new Set(devices.map((d) => d.device_type)));
  const typeCounts = deviceTypesPresent.reduce<Record<string, number>>((acc, tp) => {
    acc[tp] = devices.filter((d) => d.device_type === tp).length;
    return acc;
  }, {});

  const filtered = devices.filter((d) => {
    if (filterType !== "ALL" && d.device_type !== filterType) return false;
    if (statusFilter !== "ALL" && d.status !== statusFilter) return false;
    return true;
  });

  const handleConfirmPending = async (orderId: string) => {
    setFloorError(null);
    setPendingBusyId(orderId);
    try {
      await apiFetch(`/api/v1/orders/${orderId}/confirm`, { method: "POST" });
    } catch (err) {
      setFloorError(err instanceof ApiError ? err.localized(lang) : "Failed to confirm order");
    } finally {
      await onRefresh();
      setPendingBusyId(null);
    }
  };

  const handleRejectPending = async (orderId: string) => {
    setFloorError(null);
    setPendingBusyId(orderId);
    try {
      await apiFetch(`/api/v1/orders/${orderId}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: "Rejected by cashier" }),
      });
    } catch (err) {
      setFloorError(err instanceof ApiError ? err.localized(lang) : "Failed to reject order");
    } finally {
      await onRefresh();
      setPendingBusyId(null);
    }
  };

  const handleQuickStartOpen = async (device: DeviceFloor) => {
    setFloorError(null);
    setBusyDeviceId(device.id);
    try {
      await apiFetch("/api/v1/sessions/start", {
        method: "POST",
        body: JSON.stringify({
          device_id: device.id,
          billing_mode: "open",
          player_mode: "single",
        }),
      });
      await onRefresh();
    } catch (err) {
      setFloorError(err instanceof ApiError ? err.localized(lang) : "Failed to start session");
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleConfirmTimedStart = async () => {
    if (!timedTarget) return;
    const mins = Number(timedMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 720) {
      setTimedError(lang === "ar" ? "المدة يجب أن تكون بين 1 و 720 دقيقة" : "Duration must be between 1 and 720 minutes");
      return;
    }
    setFloorError(null);
    setTimedError(null);
    setTimedBusy(true);
    try {
      await apiFetch("/api/v1/sessions/start", {
        method: "POST",
        body: JSON.stringify({
          device_id: timedTarget.id,
          billing_mode: "timed",
          player_mode: timedMode,
          planned_minutes: mins,
        }),
      });
      setTimedTarget(null);
      await onRefresh();
    } catch (err) {
      setTimedError(err instanceof ApiError ? err.localized(lang) : "Failed to start timed session");
    } finally {
      setTimedBusy(false);
    }
  };

  const handleStartWithCustomerChoice = async (customerId: string | null) => {
    if (!custTarget) return;
    setFloorError(null);
    setCustBusy(true);
    try {
      await apiFetch("/api/v1/sessions/start", {
        method: "POST",
        body: JSON.stringify({
          device_id: custTarget.id,
          billing_mode: "open",
          player_mode: "single",
          customer_id: customerId,
        }),
      });
      setCustTarget(null);
      setCustSearch("");
      await onRefresh();
    } catch (err) {
      setFloorError(err instanceof ApiError ? err.localized(lang) : "Failed to start session");
    } finally {
      setCustBusy(false);
    }
  };

  const matchedCustomers = customers.filter(
    (c) =>
      !c.archived_at &&
      (c.name.toLowerCase().includes(custSearch.trim().toLowerCase()) ||
        (c.phone || "").includes(custSearch.trim())),
  );

  return (
    <div className="space-y-5">
      {/* Live Shift Status & Command Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold tracking-wider uppercase text-emerald-400 flex items-center gap-2">
            <span className="live-dot bg-emerald-400 text-emerald-400" />
            {t("onlineLabel")} • {tenant.name}
          </div>
          <h2 className="text-xl font-extrabold text-white">{t("navFloor")}</h2>
        </div>
        {activeShift && (
          <div className="px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs flex items-center gap-2 text-emerald-300 font-bold">
            <Clock className="w-4 h-4" />
            <span>{t("shiftActiveBadge")}</span>
            <span className="text-slate-400 font-normal">
              {new Date(activeShift.opened_at).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-US", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
        )}
      </div>

      {floorError && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between animate-banner-slide">
          <span>{floorError}</span>
          <button onClick={() => setFloorError(null)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 stagger-grid">
        <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
          <div className="text-xs text-slate-400">{t("totalStations")}</div>
          <div className="text-2xl font-extrabold text-white mt-1">
            <AnimatedNumber value={devices.length} />
          </div>
        </div>
        <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-emerald-500/30">
          <div className="text-xs text-emerald-300">{t("available")}</div>
          <div className="text-2xl font-extrabold text-emerald-400 mt-1">
            <AnimatedNumber value={availableCount} />
          </div>
        </div>
        <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-amber-500/30">
          <div className="text-xs text-amber-300">{t("inSessionCount")}</div>
          <div className="text-2xl font-extrabold text-amber-400 mt-1">
            <AnimatedNumber value={occupiedCount} />
          </div>
        </div>
        <div className="kpi-card p-4 rounded-2xl bg-[#131a2a] border border-cyan-500/30">
          <div className="text-xs text-cyan-300">{t("pendingQrOrders")}</div>
          <div className="text-2xl font-extrabold text-cyan-400 mt-1">
            <AnimatedNumber value={pendingOrders.length} />
          </div>
        </div>
      </div>

      {/* Pending QR Orders Confirmation Queue */}
      {pendingOrders.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/40 space-y-2.5 animate-banner-slide">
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
                    {ord.device_name || t("deviceLabel")} • {formatMoney(ord.total_amount, tenant.currency, lang)}
                  </div>
                  <div className="text-slate-300">
                    {ord.items.map((i) => `${i.qty}× ${i.item_name_snapshot}`).join(", ")}
                  </div>
                  {ord.customer_note && <div className="text-amber-300">"{ord.customer_note}"</div>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    disabled={pendingBusyId === ord.id}
                    onClick={() => handleConfirmPending(ord.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1"
                  >
                    {pendingBusyId === ord.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    {t("confirmOrder")}
                  </button>
                  <button
                    disabled={pendingBusyId === ord.id}
                    onClick={() => handleRejectPending(ord.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 disabled:opacity-50 text-rose-300 font-bold text-xs flex items-center gap-1"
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

      {/* Filter Bar with Live Counts */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["ALL", `${t("all")} (${devices.length})`],
              ["available", `${t("available")} (${availableCount})`],
              ["occupied", `${t("inSessionCount")} (${occupiedCount})`],
            ] as const
          ).map(([st, label]) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                statusFilter === st
                  ? "bg-emerald-500 text-slate-950 border-emerald-400"
                  : "bg-[#131a2a] text-slate-300 border-slate-800"
              }`}
            >
              {label}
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
              {type === "ALL" ? `${t("all")} (${devices.length})` : `${type} (${typeCounts[type] ?? 0})`}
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
      <div
        key={`${filterType}-${statusFilter}`}
        className={`stagger-grid grid grid-cols-1 sm:grid-cols-2 ${compact ? "lg:grid-cols-4 xl:grid-cols-5 gap-3" : "lg:grid-cols-3 xl:grid-cols-4 gap-4"}`}
      >
        {filtered.map((device) => (
          <DeviceCard
            key={device.id}
            device={device}
            currency={tenant.currency}
            lang={lang}
            compact={compact}
            isBusy={busyDeviceId === device.id}
            onStart={setStartTarget}
            onQuickStartOpen={handleQuickStartOpen}
            onStartTimed={(d) => {
              setTimedTarget(d);
              setTimedMode("single");
              setTimedMinutes("60");
              setTimedError(null);
            }}
            onStartWithCustomer={(d) => {
              setCustTarget(d);
              setCustSearch("");
            }}
            onManage={(d) => setManageTargetId(d.id)}
            onShowQr={(d) => setQrTargetId(d.id)}
          />
        ))}
      </div>

      {/* Set Session Duration Modal (SET TIME) */}
      {timedTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <h3 className="font-extrabold text-white">{t("setTime")} — {timedTarget.name}</h3>
                <p className="text-xs text-slate-400">{timedTarget.device_type}</p>
              </div>
              <button onClick={() => setTimedTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(["single", "multi"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTimedMode(m)}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    timedMode === m ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#0b0f19] border-slate-700 text-slate-300"
                  }`}
                >
                  {t(m)}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">{t("minutes")} (1 - 720)</label>
              <input
                type="number"
                min={1}
                max={720}
                value={timedMinutes}
                onChange={(e) => setTimedMinutes(e.target.value)}
                className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[15, 30, 60, 90, 120].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTimedMinutes(String(m))}
                  className={`py-1.5 rounded-lg text-xs font-bold border ${
                    Number(timedMinutes) === m
                      ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                      : "bg-[#0b0f19] border-slate-800 text-slate-300"
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>

            {timedError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                {timedError}
              </div>
            )}

            <div className="flex gap-2">
              <button type="button" onClick={() => setTimedTarget(null)} className="flex-1 py-2 rounded-xl bg-slate-800 text-xs font-bold">
                {t("cancel")}
              </button>
              <button
                type="button"
                disabled={timedBusy}
                onClick={handleConfirmTimedStart}
                className="flex-1 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                {timedBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Start With Customer Modal */}
      {custTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-white flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-cyan-400" />
                {t("startWithCustomer")} — {custTarget.name}
              </h3>
              <button onClick={() => setCustTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
              <input
                autoFocus
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                placeholder={t("selectCustomer")}
                className="w-full ps-8 pe-3 py-2 bg-[#0b0f19] border border-slate-700 rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
              <button
                type="button"
                disabled={custBusy}
                onClick={() => handleStartWithCustomerChoice(null)}
                className="w-full text-start px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 border border-emerald-500/30 text-emerald-300 font-bold"
              >
                {t("guestWalkIn")}
              </button>
              {matchedCustomers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={custBusy}
                  onClick={() => handleStartWithCustomerChoice(c.id)}
                  className="w-full flex justify-between px-3 py-2 rounded-xl bg-[#0b0f19] hover:bg-slate-800 disabled:opacity-50 border border-slate-800 text-slate-200"
                >
                  <span className="font-bold">{c.name}</span>
                  <span className="text-slate-400">{c.phone || "—"}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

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
