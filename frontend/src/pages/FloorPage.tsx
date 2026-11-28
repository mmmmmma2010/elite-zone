import { useState } from "react";
import { DeviceCard } from "../components/DeviceCard";
import { DeviceQrModal } from "../components/DeviceQrModal";
import { ReceiptPrintModal } from "../components/ReceiptPrintModal";
import { SessionDetailModal } from "../components/SessionDetailModal";
import { StartSessionModal } from "../components/StartSessionModal";
import { getT } from "../i18n/translations";
import type { Customer, DeviceFloor, Lang, MenuItem, SessionDetail, UserRole } from "../types";

interface FloorPageProps {
  devices: DeviceFloor[];
  menuItems: MenuItem[];
  customers: Customer[];
  cafeName: string;
  cashierName: string;
  userRole: UserRole;
  currency: string;
  lang: Lang;
  onRefresh: () => void;
}

export function FloorPage({
  devices,
  menuItems,
  customers,
  cafeName,
  cashierName,
  userRole,
  currency,
  lang,
  onRefresh,
}: FloorPageProps) {
  const t = getT(lang);
  const [filterType, setFilterType] = useState<string>("ALL");
  const [startTarget, setStartTarget] = useState<DeviceFloor | null>(null);
  const [manageTargetId, setManageTargetId] = useState<string | null>(null);
  const [qrTargetId, setQrTargetId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SessionDetail | null>(null);

  const manageTarget = devices.find((d) => d.id === manageTargetId && d.active_session) ?? null;
  const qrTarget = devices.find((d) => d.id === qrTargetId) ?? null;

  const occupiedCount = devices.filter((d) => d.status === "occupied").length;
  const availableCount = devices.filter((d) => d.status === "available").length;
  const filtered = filterType === "ALL" ? devices : devices.filter((d) => d.device_type === filterType);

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
        <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
          <div className="text-xs text-slate-400">{t("maintenance")}</div>
          <div className="text-2xl font-extrabold text-slate-300 mt-1">
            {devices.filter((d) => d.status === "maintenance").length}
          </div>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {["ALL", "PS5", "VIP", "PS4", "PC", "BILLIARDS"].map((type) => (
          <button
            key={type}
            onClick={() => setFilterType(type)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
              filterType === type
                ? "bg-cyan-500 text-slate-950 border-cyan-400"
                : "bg-[#131a2a] text-slate-300 border-slate-800 hover:border-slate-600"
            }`}
          >
            {type === "ALL" ? t("all") : type}
          </button>
        ))}
      </div>

      {/* Device Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filtered.map((device) => (
          <DeviceCard
            key={device.id}
            device={device}
            currency={currency}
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
          currency={currency}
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
          userRole={userRole}
          currency={currency}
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
          cafeName={cafeName}
          cashierName={cashierName}
          currency={currency}
          lang={lang}
          onClose={() => setReceipt(null)}
        />
      )}

      {qrTarget && (
        <DeviceQrModal
          device={qrTarget}
          cafeName={cafeName}
          userRole={userRole}
          lang={lang}
          onClose={() => setQrTargetId(null)}
          onRegenerated={onRefresh}
        />
      )}
    </div>
  );
}
