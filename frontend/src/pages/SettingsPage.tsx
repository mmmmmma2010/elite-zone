import { useEffect, useState, type FormEvent } from "react";
import { Plus, QrCode, Settings as SettingsIcon } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { DeviceQrModal } from "../components/DeviceQrModal";
import { getT } from "../i18n/translations";
import type { DeviceFloor, Lang, User, UserRole } from "../types";
import { formatMoney } from "../utils/format";

interface SettingsPageProps {
  devices: DeviceFloor[];
  cafeName: string;
  currency: string;
  lang: Lang;
  onRefresh: () => void;
}

export function SettingsPage({ devices, cafeName, currency, lang, onRefresh }: SettingsPageProps) {
  const t = getT(lang);
  const [qrTargetId, setQrTargetId] = useState<string | null>(null);
  const qrTarget = devices.find((d) => d.id === qrTargetId) ?? null;
  const [users, setUsers] = useState<User[]>([]);
  const [devName, setDevName] = useState("");
  const [devType, setDevType] = useState<DeviceFloor["device_type"]>("PS5");
  const [rateSingle, setRateSingle] = useState("60");
  const [rateMulti, setRateMulti] = useState("80");
  const [rateMatch, setRateMatch] = useState("25");

  const [staffName, setStaffName] = useState("");
  const [staffUsername, setStaffUsername] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState<UserRole>("cashier");
  const [error, setError] = useState<string | null>(null);

  const loadUsers = async () => {
    try {
      const data = await apiFetch<User[]>("/api/v1/users");
      setUsers(data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleAddDevice = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/devices", {
        method: "POST",
        body: JSON.stringify({
          name: devName,
          device_type: devType,
          rate_single: rateSingle,
          rate_multi: rateMulti,
          rate_match: rateMatch,
          sort_order: devices.length + 1,
        }),
      });
      setDevName("");
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/users", {
        method: "POST",
        body: JSON.stringify({
          name: staffName,
          username: staffUsername,
          password: staffPassword,
          role: staffRole,
        }),
      });
      setStaffName("");
      setStaffUsername("");
      setStaffPassword("");
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
        <SettingsIcon className="w-5 h-5 text-cyan-400" />
        {t("navSettings")}
      </h2>

      {error && <div className="p-3 rounded-xl bg-rose-500/15 text-rose-300 text-sm">{error}</div>}

      {/* Add Device */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
        <h3 className="font-bold text-white">{t("addDevice")}</h3>
        <form onSubmit={handleAddDevice} className="grid grid-cols-2 md:grid-cols-6 gap-2">
          <input required placeholder="PS5 - 03" value={devName} onChange={(e) => setDevName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          <select value={devType} onChange={(e) => setDevType(e.target.value as DeviceFloor["device_type"])} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs">
            {["PS5", "VIP", "PS4", "PC", "BILLIARDS"].map((dt) => (
              <option key={dt} value={dt}>{dt}</option>
            ))}
          </select>
          <input type="number" required value={rateSingle} onChange={(e) => setRateSingle(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          <input type="number" required value={rateMulti} onChange={(e) => setRateMulti(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          <input type="number" required value={rateMatch} onChange={(e) => setRateMatch(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          <button type="submit" className="py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1">
            <Plus className="w-4 h-4" />
            {t("save")}
          </button>
        </form>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          {devices.map((d) => (
            <div key={d.id} className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-start justify-between gap-2">
              <div>
                <div className="font-bold text-white">{d.name} ({d.device_type})</div>
                <div className="text-slate-400 mt-1">
                  {formatMoney(d.rate_single, currency, lang)} / {formatMoney(d.rate_multi, currency, lang)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrTargetId(d.id)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500/20 text-cyan-300 border border-slate-700"
                title={t("showQr")}
              >
                <QrCode className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Add Staff User */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
        <h3 className="font-bold text-white">{t("addUser")}</h3>
        <form onSubmit={handleAddUser} className="grid grid-cols-2 md:grid-cols-5 gap-2">
          <input required placeholder="Name" value={staffName} onChange={(e) => setStaffName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          <input required placeholder={t("username")} value={staffUsername} onChange={(e) => setStaffUsername(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          <input required type="password" placeholder={t("password")} value={staffPassword} onChange={(e) => setStaffPassword(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          <select value={staffRole} onChange={(e) => setStaffRole(e.target.value as UserRole)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs">
            <option value="cashier">{t("cashier")}</option>
            <option value="manager">{t("manager")}</option>
            <option value="owner">{t("owner")}</option>
          </select>
          <button type="submit" className="py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1">
            <Plus className="w-4 h-4" />
            {t("save")}
          </button>
        </form>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          {users.map((u) => (
            <div key={u.id} className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex justify-between">
              <div>
                <div className="font-bold text-white">{u.name}</div>
                <div className="text-slate-400">@{u.username}</div>
              </div>
              <span className="px-2 py-0.5 h-fit rounded bg-cyan-500/15 text-cyan-300 font-bold">{t(u.role)}</span>
            </div>
          ))}
        </div>
      </div>

      {qrTarget && (
        <DeviceQrModal
          device={qrTarget}
          cafeName={cafeName}
          userRole="owner"
          lang={lang}
          onClose={() => setQrTargetId(null)}
          onRegenerated={onRefresh}
        />
      )}
    </div>
  );
}
