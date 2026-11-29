import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Database,
  Download,
  Edit3,
  Eye,
  Gift,
  History,
  KeyRound,
  Percent,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Wifi,
  X,
} from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { DeviceQrModal } from "../components/DeviceQrModal";
import { getT } from "../i18n/translations";
import {
  ALL_PERMISSIONS,
  type AuditLog,
  type DeviceFloor,
  type DevicePriceHistory,
  type DeviceType,
  type Lang,
  type MenuItem,
  type OfflineTerminal,
  type Promotion,
  type RewardRule,
  type StaffPermission,
  type TenantSettingsFull,
  type User,
  type UserRole,
} from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface SettingsPageProps {
  devices: DeviceFloor[];
  menuItems: MenuItem[];
  cafeName: string;
  currency: string;
  lang: Lang;
  onRefresh: () => void;
}

type SettingsTab =
  | "general"
  | "billing"
  | "printing"
  | "devices"
  | "promotions"
  | "rewards"
  | "staff"
  | "audit"
  | "offline"
  | "data";

const ALL_PERMISSION_KEYS: readonly StaffPermission[] = ALL_PERMISSIONS;

export function SettingsPage({
  devices,
  menuItems,
  cafeName,
  currency,
  lang,
  onRefresh,
}: SettingsPageProps) {
  const t = getT(lang);
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Tenant settings
  const [settings, setSettings] = useState<TenantSettingsFull | null>(null);

  // Change password
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmNewPw, setConfirmNewPw] = useState("");

  // Print UI helpers
  const [showSystemNameInHeader, setShowSystemNameInHeader] = useState(true);

  // Edit station modal
  const [editDevice, setEditDevice] = useState<DeviceFloor | null>(null);
  const [editDevName, setEditDevName] = useState("");
  const [editDevType, setEditDevType] = useState("");
  const [editRateSingle, setEditRateSingle] = useState("");
  const [editRateMulti, setEditRateMulti] = useState("");
  const [editRateMatch, setEditRateMatch] = useState("");
  const [editSupportsMatches, setEditSupportsMatches] = useState(true);

  // Edit staff modal
  const [editUser, setEditUser] = useState<User | null>(null);
  const [editUserName, setEditUserName] = useState("");
  const [editUserRole, setEditUserRole] = useState<UserRole>("staff");
  const [editUserPerms, setEditUserPerms] = useState<StaffPermission[]>([]);
  const [editUserActive, setEditUserActive] = useState(true);

  // Operations Log (Audit)
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditAction, setAuditAction] = useState("");
  const [auditFrom, setAuditFrom] = useState("");
  const [auditTo, setAuditTo] = useState("");
  const [auditPage, setAuditPage] = useState(0);
  const [auditDetail, setAuditDetail] = useState<AuditLog | null>(null);

  // Devices & DeviceTypes & Price History
  const [deviceTypes, setDeviceTypes] = useState<DeviceType[]>([]);
  const [dtName, setDtName] = useState("");
  const [dtIcon, setDtIcon] = useState("Gamepad2");
  const [dtColor, setDtColor] = useState("cyan");

  const [devName, setDevName] = useState("");
  const [devType, setDevType] = useState("PS5");
  const [rateSingle, setRateSingle] = useState("60");
  const [rateMulti, setRateMulti] = useState("80");
  const [rateMatch, setRateMatch] = useState("25");
  const [qrTargetId, setQrTargetId] = useState<string | null>(null);
  const [priceHistDevice, setPriceHistDevice] = useState<DeviceFloor | null>(null);
  const [priceHistory, setPriceHistory] = useState<DevicePriceHistory[]>([]);

  // Promotions
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [promoName, setPromoName] = useState("");
  const [promoType, setPromoType] = useState<"PERCENTAGE" | "FIXED_HOURLY_PRICE">("PERCENTAGE");
  const [promoValue, setPromoValue] = useState("20");
  const [promoScope, setPromoScope] = useState<"ALL_HOURLY" | "DEVICE_TYPE" | "DEVICE">("ALL_HOURLY");
  const [promoStarts, setPromoStarts] = useState(() => new Date().toISOString().slice(0, 16));
  const [promoEnds, setPromoEnds] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 16));

  // Rewards
  const [rewards, setRewards] = useState<RewardRule[]>([]);
  const [rewName, setRewName] = useState("");
  const [rewType, setRewType] = useState<"FREE_TIME" | "FREE_DRINK">("FREE_TIME");
  const [rewThreshold, setRewThreshold] = useState("120");
  const [rewFreeMin, setRewFreeMin] = useState("30");
  const [rewProductId, setRewProductId] = useState(menuItems[0]?.id ?? "");

  // Staff & 10 permissions
  const [users, setUsers] = useState<User[]>([]);
  const [staffName, setStaffName] = useState("");
  const [staffUsername, setStaffUsername] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState<UserRole>("staff");
  const [staffPerms, setStaffPerms] = useState<StaffPermission[]>([
    "dashboard_sessions",
    "cafeteria",
    "shift_management",
    "apply_discounts",
  ]);

  // Offline terminals
  const [terminals, setTerminals] = useState<OfflineTerminal[]>([]);
  const [terminalName, setTerminalName] = useState("Main Cashier PC");

  // Data management
  const [importJson, setImportJson] = useState("");
  const [importPreview, setImportPreview] = useState<Record<string, number> | null>(null);
  const [confirmText, setConfirmText] = useState("");

  const qrTarget = devices.find((d) => d.id === qrTargetId) ?? null;

  const loadAll = useCallback(async () => {
    try {
      const [ts, dts, prm, rwd, us, trm] = await Promise.all([
        apiFetch<TenantSettingsFull>("/api/v1/settings/tenant").catch(() => null),
        apiFetch<DeviceType[]>("/api/v1/device-types").catch(() => []),
        apiFetch<Promotion[]>("/api/v1/promotions").catch(() => []),
        apiFetch<RewardRule[]>("/api/v1/rewards").catch(() => []),
        apiFetch<User[]>("/api/v1/users").catch(() => []),
        apiFetch<OfflineTerminal[]>("/api/v1/offline/terminals").catch(() => []),
      ]);
      if (ts) setSettings(ts);
      setDeviceTypes(dts);
      setPromotions(prm);
      setRewards(rwd);
      setUsers(us);
      setTerminals(trm);
    } catch {
      // ignore permission-gated sections
    }
  }, []);

  const loadAuditLogs = useCallback(
    async (pageIdx = auditPage) => {
      try {
        const qs = new URLSearchParams({ limit: "25", offset: String(pageIdx * 25) });
        if (auditAction) qs.set("action", auditAction);
        if (auditFrom) qs.set("from_date", auditFrom);
        if (auditTo) qs.set("to_date", auditTo);
        if (auditSearch.trim()) qs.set("search", auditSearch.trim());
        const rows = await apiFetch<AuditLog[]>(`/api/v1/reports/audit?${qs.toString()}`);
        setAuditLogs(rows);
      } catch {
        // ignore if permission absent
      }
    },
    [auditAction, auditFrom, auditTo, auditSearch, auditPage],
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeTab === "audit") {
      loadAuditLogs();
    }
  }, [activeTab, loadAuditLogs]);

  const saveSettings = async (patch: Partial<TenantSettingsFull>) => {
    setError(null);
    setNotice(null);
    try {
      const updated = await apiFetch<TenantSettingsFull>("/api/v1/settings/tenant", {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setSettings(updated);
      setNotice(lang === "ar" ? "تم حفظ الإعدادات" : "Settings saved");
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (confirmNewPw && newPw !== confirmNewPw) {
      setError(lang === "ar" ? "كلمة المرور الجديدة غير متطابقة" : "Passwords do not match");
      return;
    }
    try {
      await apiFetch("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: curPw, new_password: newPw }),
      });
      setCurPw("");
      setNewPw("");
      setConfirmNewPw("");
      setNotice(lang === "ar" ? "تم تغيير كلمة المرور" : "Password changed");
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleSaveEditDevice = async (e: FormEvent) => {
    e.preventDefault();
    if (!editDevice) return;
    setError(null);
    try {
      await apiFetch(`/api/v1/devices/${editDevice.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editDevName,
          device_type: editDevType,
          rate_single: editRateSingle,
          rate_multi: editRateMulti,
          rate_match: editRateMatch,
          supports_matches: editSupportsMatches,
        }),
      });
      setEditDevice(null);
      setNotice(lang === "ar" ? "تم تحديث الجهاز" : "Station updated");
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleDeleteDevice = async (deviceId: string) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/devices/${deviceId}`, { method: "DELETE" });
      setNotice(lang === "ar" ? "تم حذف / أرشفة الجهاز" : "Station removed/archived");
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleSaveEditUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setError(null);
    try {
      await apiFetch(`/api/v1/users/${editUser.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editUserName,
          role: editUserRole,
          permissions: editUserPerms,
          is_active: editUserActive,
        }),
      });
      setEditUser(null);
      await loadAll();
      setNotice(lang === "ar" ? "تم تحديث حساب الموظف" : "Staff account updated");
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleAddDeviceType = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/device-types", {
        method: "POST",
        body: JSON.stringify({
          name: dtName,
          icon: dtIcon || "Gamepad2",
          color: dtColor || "cyan",
        }),
      });
      setDtName("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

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

  const openPriceHistory = async (d: DeviceFloor) => {
    setPriceHistDevice(d);
    try {
      const hist = await apiFetch<DevicePriceHistory[]>(`/api/v1/devices/${d.id}/price-history`);
      setPriceHistory(hist);
    } catch {
      setPriceHistory([]);
    }
  };

  const handleAddPromotion = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/promotions", {
        method: "POST",
        body: JSON.stringify({
          name: promoName,
          promo_type: promoType,
          value: promoValue,
          target_scope: promoScope,
          starts_at: new Date(promoStarts).toISOString(),
          ends_at: new Date(promoEnds).toISOString(),
          is_active: true,
        }),
      });
      setPromoName("");
      await loadAll();
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleAddReward = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/rewards", {
        method: "POST",
        body: JSON.stringify({
          name: rewName,
          reward_type: rewType,
          threshold_minutes: Number(rewThreshold) || 120,
          free_minutes: rewType === "FREE_TIME" ? Number(rewFreeMin) || 30 : null,
          product_id: rewType === "FREE_DRINK" ? rewProductId || menuItems[0]?.id : null,
          is_active: true,
        }),
      });
      setRewName("");
      await loadAll();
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
          permissions: staffPerms,
        }),
      });
      setStaffName("");
      setStaffUsername("");
      setStaffPassword("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleRegisterTerminal = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/offline/terminals", {
        method: "POST",
        body: JSON.stringify({ name: terminalName }),
      });
      await loadAll();
      setNotice(lang === "ar" ? "تم تسجيل الجهاز الأساسي للأوفلاين" : "Offline terminal registered");
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleSyncTerminal = async (terminalId: string) => {
    setError(null);
    try {
      await apiFetch("/api/v1/offline/sync", {
        method: "POST",
        body: JSON.stringify({ terminal_id: terminalId, operations: [] }),
      });
      await loadAll();
      setNotice(lang === "ar" ? "تمت مزامنة الجهاز بنجاح" : "Terminal synced");
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleDownloadBackup = async () => {
    const data = await apiFetch<Record<string, unknown>>("/api/v1/data/backup");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ps-cafe-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePreviewImport = async () => {
    setError(null);
    try {
      const parsed = JSON.parse(importJson);
      const res = await apiFetch<Record<string, number>>("/api/v1/data/import/preview", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      setImportPreview(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Invalid JSON");
    }
  };

  const handleApplyImport = async () => {
    setError(null);
    try {
      const parsed = JSON.parse(importJson);
      await apiFetch("/api/v1/data/import", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      setNotice("Backup imported safely");
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Import failed");
    }
  };

  const handleDestructive = async (endpoint: string, confirmation: string) => {
    if (confirmText !== confirmation) {
      setError(`Type "${confirmation}" to confirm`);
      return;
    }
    setError(null);
    try {
      await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({ confirmation }),
      });
      setConfirmText("");
      setNotice(`Executed ${confirmation}`);
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Operation failed");
    }
  };

  const togglePerm = (p: StaffPermission) => {
    setStaffPerms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: "general", label: lang === "ar" ? "عام والأمان" : "General & Security" },
    { id: "billing", label: lang === "ar" ? "الخصومات والخدمة" : "Discount & Service" },
    { id: "printing", label: lang === "ar" ? "الطباعة" : "Printing" },
    { id: "devices", label: lang === "ar" ? "الأجهزة والأسعار" : "Devices & Types" },
    { id: "promotions", label: t("promotionsTitle") },
    { id: "rewards", label: t("rewardsTitle") },
    { id: "staff", label: lang === "ar" ? "الموظفون والصلاحيات" : "Staff & 10 Perms" },
    { id: "audit", label: t("auditLog") },
    { id: "offline", label: lang === "ar" ? "جهاز الأوفلاين" : "Offline Terminal" },
    { id: "data", label: lang === "ar" ? "إدارة البيانات" : "Data Management" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-cyan-400" />
          {t("navSettings")}
        </h2>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setActiveTab(tb.id)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition ${
              activeTab === tb.id
                ? "bg-cyan-500 text-slate-950 border-cyan-400"
                : "bg-[#131a2a] border-slate-800 text-slate-300 hover:bg-slate-800"
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm">{notice}</div>}

      {/* 1. General & Security */}
      {activeTab === "general" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {settings && (
            <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-white">{lang === "ar" ? "إعدادات المكان" : "Cafe Preferences"}</h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Cafe Name</label>
                  <input
                    value={settings.cafeName}
                    onChange={(e) => setSettings({ ...settings, cafeName: e.target.value })}
                    className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Currency / Symbol</label>
                  <div className="flex gap-1.5">
                    <input
                      value={settings.currency}
                      onChange={(e) => setSettings({ ...settings, currency: e.target.value })}
                      className="w-1/2 bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
                    />
                    <input
                      value={settings.currencySymbol}
                      onChange={(e) => setSettings({ ...settings, currencySymbol: e.target.value })}
                      className="w-1/2 bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Timezone</label>
                  <input
                    value={settings.timezone}
                    onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                    className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Time Rounding (min)</label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    value={settings.roundingMinutes}
                    onChange={(e) => setSettings({ ...settings, roundingMinutes: Number(e.target.value) })}
                    className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  saveSettings({
                    cafeName: settings.cafeName,
                    currency: settings.currency,
                    currencySymbol: settings.currencySymbol,
                    timezone: settings.timezone,
                    roundingMinutes: settings.roundingMinutes,
                  })
                }
                className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs"
              >
                {t("save")}
              </button>
            </div>
          )}

          <form onSubmit={handleChangePassword} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400" />
              {lang === "ar" ? "تغيير كلمة المرور" : "Change Password"}
            </h3>
            <input
              type="password"
              required
              placeholder="Current Password"
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="password"
              required
              placeholder="New Password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="password"
              required
              placeholder="Confirm New Password"
              value={confirmNewPw}
              onChange={(e) => setConfirmNewPw(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
            />
            <div className="text-[11px] text-slate-400">
              {lang === "ar" ? "سيتم إنهاء جميع الجلسات المفتوحة بعد الحفظ." : "All open sessions end after saving."}
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs">
              {t("save")}
            </button>
          </form>
        </div>
      )}

      {/* 2. Discount, Service & Rounding */}
      {activeTab === "billing" && settings && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4 text-xs max-w-2xl">
          <h3 className="font-bold text-white text-sm">{lang === "ar" ? "إعدادات الفاتورة والخدمة" : "Billing Rules"}</h3>
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={settings.discountEnabled}
              onChange={(e) => setSettings({ ...settings, discountEnabled: e.target.checked })}
            />
            <span>{lang === "ar" ? "تفعيل الخصومات على الجلسات" : "Enable Session Discounts"}</span>
          </label>
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={settings.roundToNearest5}
              onChange={(e) => setSettings({ ...settings, roundToNearest5: e.target.checked })}
            />
            <span>{t("roundingLabel")} (CEIL 5 EGP)</span>
          </label>
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={settings.serviceEnabled}
              onChange={(e) => setSettings({ ...settings, serviceEnabled: e.target.checked })}
            />
            <span>{t("serviceCharge")}</span>
          </label>
          {settings.serviceEnabled && (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={settings.serviceType}
                onChange={(e) => setSettings({ ...settings, serviceType: e.target.value as "PERCENTAGE" | "FIXED" })}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
              >
                <option value="PERCENTAGE">PERCENTAGE (%)</option>
                <option value="FIXED">FIXED ({currency})</option>
              </select>
              <input
                type="number"
                step="0.01"
                value={settings.serviceValue}
                onChange={(e) => setSettings({ ...settings, serviceValue: e.target.value })}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
              />
            </div>
          )}
          <button
            type="button"
            onClick={() =>
              saveSettings({
                discountEnabled: settings.discountEnabled,
                roundToNearest5: settings.roundToNearest5,
                serviceEnabled: settings.serviceEnabled,
                serviceType: settings.serviceType,
                serviceValue: settings.serviceValue,
              })
            }
            className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold"
          >
            {t("save")}
          </button>
        </div>
      )}

      {/* 3. Printing & Live Receipt Preview */}
      {activeTab === "printing" && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <Printer className="w-4 h-4 text-cyan-400" />
              {lang === "ar" ? "إعدادات الطباعة والفواتير" : "Receipt Printing"}
            </h3>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={settings.printEnabled}
                onChange={(e) => setSettings({ ...settings, printEnabled: e.target.checked })}
              />
              <span>Enable printing option at checkout</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Paper Size</label>
                <select
                  value={settings.paperSize}
                  onChange={(e) => setSettings({ ...settings, paperSize: e.target.value as "58MM" | "80MM" | "A4" })}
                  className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
                >
                  <option value="58MM">58MM Compact Thermal</option>
                  <option value="80MM">80MM Standard Thermal</option>
                  <option value="A4">A4 Standard Paper</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Copies</label>
                <div className="flex items-center gap-2 bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-1">
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, copies: Math.max(1, settings.copies - 1) })}
                    className="px-2 py-1 rounded bg-slate-800 font-bold"
                  >
                    −
                  </button>
                  <span className="flex-1 text-center font-bold text-white">{settings.copies}</span>
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, copies: Math.min(5, settings.copies + 1) })}
                    className="px-2 py-1 rounded bg-slate-800 font-bold"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={settings.autoPrint}
                onChange={(e) => setSettings({ ...settings, autoPrint: e.target.checked })}
              />
              <span>Auto-print receipt on checkout</span>
            </label>
            <label className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={showSystemNameInHeader}
                onChange={(e) => setShowSystemNameInHeader(e.target.checked)}
              />
              <span>Show System Name in Header</span>
            </label>
            <input
              placeholder="Receipt Header (Cafe Name)"
              value={settings.receiptHeader ?? ""}
              onChange={(e) => setSettings({ ...settings, receiptHeader: e.target.value })}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
            />
            <input
              placeholder="Receipt Footer"
              value={settings.receiptFooter ?? ""}
              onChange={(e) => setSettings({ ...settings, receiptFooter: e.target.value })}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  saveSettings({
                    printEnabled: settings.printEnabled,
                    paperSize: settings.paperSize,
                    copies: settings.copies,
                    autoPrint: settings.autoPrint,
                    receiptHeader: settings.receiptHeader,
                    receiptFooter: settings.receiptFooter,
                  })
                }
                className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold"
              >
                {t("save")}
              </button>
              <button
                type="button"
                onClick={() =>
                  saveSettings({
                    printEnabled: true,
                    paperSize: "80MM",
                    copies: 1,
                    autoPrint: false,
                    receiptHeader: cafeName,
                    receiptFooter: "شكراً لزيارتكم • Thank you for visiting",
                  })
                }
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
              >
                Reset defaults
              </button>
            </div>
          </div>

          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 flex flex-col items-center justify-center space-y-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-bold">{t("receiptPreview")}</div>
            <div
              className={`bg-white text-slate-900 rounded-xl p-4 shadow-lg font-mono text-xs space-y-2 border border-slate-300 ${
                settings.paperSize === "58MM" ? "w-56" : settings.paperSize === "A4" ? "w-full max-w-md" : "w-72"
              }`}
            >
              {showSystemNameInHeader && (
                <div className="text-center font-extrabold text-sm">{settings.receiptHeader || cafeName}</div>
              )}
              <div className="border-t border-dashed border-slate-400 pt-2 flex justify-between">
                <span>جلسة #001</span>
                <span>45 دقيقة</span>
              </div>
              <div className="flex justify-between">
                <span>بيبسي ×2</span>
                <span>20.00 {settings.currencySymbol}</span>
              </div>
              <div className="border-t border-dashed border-slate-400 pt-2 flex justify-between font-extrabold text-sm">
                <span>الإجمالي</span>
                <span>85.00 {settings.currencySymbol}</span>
              </div>
              <div className="text-center text-[10px] text-slate-600 pt-1">
                {settings.receiptFooter || "شكراً لزيارتكم"}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Devices & Custom DeviceTypes */}
      {activeTab === "devices" && (
        <div className="space-y-6">
          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white">{t("addDevice")}</h3>
            <form onSubmit={handleAddDevice} className="grid grid-cols-2 md:grid-cols-6 gap-2">
              <input required placeholder="PS5 - 03" value={devName} onChange={(e) => setDevName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
              <select value={devType} onChange={(e) => setDevType(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs">
                {(deviceTypes.length > 0 ? deviceTypes.map((dt) => dt.name) : ["PS5", "VIP", "PS4", "PC", "BILLIARDS"]).map((dtNameOpt) => (
                  <option key={dtNameOpt} value={dtNameOpt}>{dtNameOpt}</option>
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
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditDevice(d);
                        setEditDevName(d.name);
                        setEditDevType(d.device_type);
                        setEditRateSingle(d.rate_single);
                        setEditRateMulti(d.rate_multi);
                        setEditRateMatch(d.rate_match);
                        setEditSupportsMatches(d.supports_matches);
                      }}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      title="Edit station"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openPriceHistory(d)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700"
                      title="Price History"
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrTargetId(d.id)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500/20 text-cyan-300 border border-slate-700"
                      title={t("showQr")}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDevice(d.id)}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30"
                      title="Delete / Archive"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-white text-sm">Custom Device Types ({deviceTypes.length})</h3>
            <form onSubmit={handleAddDeviceType} className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <input required placeholder="Name (VR Arena)" value={dtName} onChange={(e) => setDtName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
              <input placeholder="Icon (Gamepad2)" value={dtIcon} onChange={(e) => setDtIcon(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
              <input placeholder="Color (cyan)" value={dtColor} onChange={(e) => setDtColor(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
              <button type="submit" className="py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold">
                + Type
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 5. Promotions */}
      {activeTab === "promotions" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Percent className="w-4 h-4 text-fuchsia-400" />
            {t("promotionsTitle")}
          </h3>
          <form onSubmit={handleAddPromotion} className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs">
            <input required placeholder="Happy Hour" value={promoName} onChange={(e) => setPromoName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
            <select value={promoType} onChange={(e) => setPromoType(e.target.value as "PERCENTAGE" | "FIXED_HOURLY_PRICE")} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2">
              <option value="PERCENTAGE">PERCENTAGE</option>
              <option value="FIXED_HOURLY_PRICE">FIXED_HOURLY_PRICE</option>
            </select>
            <input type="number" required value={promoValue} onChange={(e) => setPromoValue(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
            <select value={promoScope} onChange={(e) => setPromoScope(e.target.value as "ALL_HOURLY" | "DEVICE_TYPE" | "DEVICE")} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2">
              <option value="ALL_HOURLY">ALL_HOURLY</option>
              <option value="DEVICE_TYPE">DEVICE_TYPE</option>
              <option value="DEVICE">DEVICE</option>
            </select>
            <input type="datetime-local" value={promoStarts} onChange={(e) => setPromoStarts(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-2" />
            <div className="flex gap-1">
              <input type="datetime-local" value={promoEnds} onChange={(e) => setPromoEnds(e.target.value)} className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-2" />
              <button type="submit" className="px-3 rounded-xl bg-fuchsia-500 text-slate-950 font-bold">+</button>
            </div>
          </form>
          <div className="space-y-2 text-xs">
            {promotions.map((p) => (
              <div key={p.id} className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex justify-between items-center">
                <div>
                  <span className="font-bold text-white">{p.name}</span>
                  <span className="text-fuchsia-300 ms-2 font-mono">{p.promo_type} ({p.value}) • {p.target_scope}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/v1/promotions/${p.id}`, { method: "DELETE" });
                    await loadAll();
                  }}
                  className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. Rewards */}
      {activeTab === "rewards" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Gift className="w-4 h-4 text-emerald-400" />
            {t("rewardsTitle")}
          </h3>
          <form onSubmit={handleAddReward} className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
            <input required placeholder="Reward Name" value={rewName} onChange={(e) => setRewName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
            <select value={rewType} onChange={(e) => setRewType(e.target.value as "FREE_TIME" | "FREE_DRINK")} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2">
              <option value="FREE_TIME">FREE_TIME</option>
              <option value="FREE_DRINK">FREE_DRINK</option>
            </select>
            <input type="number" min="1" placeholder="Threshold min" value={rewThreshold} onChange={(e) => setRewThreshold(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
            {rewType === "FREE_TIME" ? (
              <input type="number" min="1" placeholder="Free min" value={rewFreeMin} onChange={(e) => setRewFreeMin(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
            ) : (
              <select value={rewProductId} onChange={(e) => setRewProductId(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2">
                {menuItems.map((m) => (
                  <option key={m.id} value={m.id}>{lang === "ar" ? m.name_ar : m.name_en}</option>
                ))}
              </select>
            )}
            <button type="submit" className="py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold">+</button>
          </form>
          <div className="space-y-2 text-xs">
            {rewards.map((r) => (
              <div key={r.id} className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex justify-between items-center">
                <div>
                  <span className="font-bold text-white">{r.name}</span>
                  <span className="text-emerald-300 ms-2">({r.reward_type} @ {r.threshold_minutes}m)</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/v1/rewards/${r.id}`, { method: "DELETE" });
                    await loadAll();
                  }}
                  className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. Staff & 10 Granular Permissions */}
      {activeTab === "staff" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-cyan-400" />
              {t("addUser")}
            </h3>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-[#0b0f19] border border-slate-800 text-slate-300">
                TOTAL: <strong className="text-white">{users.length}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#0b0f19] border border-slate-800 text-slate-300">
                STAFF: <strong className="text-emerald-300">{users.filter((u) => u.role === "staff" || u.role === "cashier").length}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#0b0f19] border border-slate-800 text-slate-300">
                CUSTOM: <strong className="text-amber-300">{users.filter((u) => u.role === "custom").length}</strong>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#0b0f19] border border-slate-800 text-slate-300">
                ADMINS: <strong className="text-cyan-300">{users.filter((u) => ["owner", "admin", "manager", "super_admin"].includes(u.role)).length}</strong>
              </span>
            </div>
          </div>
          <form onSubmit={handleAddUser} className="space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
              <input required placeholder="Name" value={staffName} onChange={(e) => setStaffName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
              <input required placeholder={t("username")} value={staffUsername} onChange={(e) => setStaffUsername(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
              <input required type="password" placeholder={t("password")} value={staffPassword} onChange={(e) => setStaffPassword(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
              <select value={staffRole} onChange={(e) => setStaffRole(e.target.value as UserRole)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2">
                <option value="staff">Staff</option>
                <option value="cashier">{t("cashier")}</option>
                <option value="manager">{t("manager")}</option>
                <option value="custom">Custom</option>
                <option value="owner">{t("owner")}</option>
              </select>
              <button type="submit" className="py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold flex items-center justify-center gap-1">
                <Plus className="w-4 h-4" />
                {t("save")}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
              {ALL_PERMISSION_KEYS.map((pk) => (
                <label key={pk} className="flex items-center gap-1.5 p-2 rounded-lg bg-[#0b0f19] border border-slate-800 text-slate-300">
                  <input type="checkbox" checked={staffPerms.includes(pk)} onChange={() => togglePerm(pk)} />
                  <span>{pk}</span>
                </label>
              ))}
            </div>
          </form>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            {users.map((u) => (
              <div key={u.id} className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-1.5">
                <div className="flex justify-between items-center gap-2">
                  <div className="font-bold text-white truncate">{u.name}</div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-bold">{u.role}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditUser(u);
                        setEditUserName(u.name);
                        setEditUserRole(u.role);
                        setEditUserPerms(u.permissions.filter((p): p is StaffPermission => ALL_PERMISSIONS.includes(p as StaffPermission)));
                        setEditUserActive(u.is_active);
                      }}
                      className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                      title="Edit account"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="text-slate-400">@{u.username} {!u.is_active ? "(disabled)" : ""}</div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {u.permissions.map((pm) => (
                    <span key={pm} className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">{pm}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7b. Operations Log (Audit) */}
      {activeTab === "audit" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="font-bold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            {t("auditLog")}
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs">
            <div className="relative md:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
              <input
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search operations..."
                className="w-full ps-8 pe-3 py-1.5 bg-[#0b0f19] border border-slate-700 rounded-xl"
              />
            </div>
            <input
              value={auditAction}
              onChange={(e) => setAuditAction(e.target.value)}
              placeholder="Action (e.g. end_session)"
              className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-1.5"
            />
            <input type="date" value={auditFrom} onChange={(e) => setAuditFrom(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-1.5" />
            <input type="date" value={auditTo} onChange={(e) => setAuditTo(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-1.5" />
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setAuditPage(0);
                  loadAuditLogs(0);
                }}
                className="flex-1 py-1.5 rounded-xl bg-cyan-500 text-slate-950 font-bold"
              >
                {t("refresh")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuditSearch("");
                  setAuditAction("");
                  setAuditFrom("");
                  setAuditTo("");
                  setAuditPage(0);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 text-slate-300 font-bold"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 text-start">Time</th>
                  <th className="py-2 text-start">User</th>
                  <th className="py-2 text-start">Operation</th>
                  <th className="py-2 text-start">Reason</th>
                  <th className="py-2 text-end">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 text-slate-400">{formatDateTime(log.created_at, lang)}</td>
                    <td className="py-2 font-semibold text-white">{log.actor_name}</td>
                    <td className="py-2 font-mono text-amber-300">{log.action}</td>
                    <td className="py-2 text-slate-300">{log.reason || "—"}</td>
                    <td className="py-2 text-end">
                      <button
                        type="button"
                        onClick={() => setAuditDetail(log)}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Page {auditPage + 1} · {auditLogs.length} operations</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={auditPage === 0}
                onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
                className="px-3 py-1 rounded-lg bg-slate-800 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={auditLogs.length < 25}
                onClick={() => setAuditPage((p) => p + 1)}
                className="px-3 py-1 rounded-lg bg-slate-800 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. Offline Primary Terminal */}
      {activeTab === "offline" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Wifi className="w-4 h-4 text-emerald-400" />
            {lang === "ar" ? "تسجيل ومزامنة جهاز الأوفلاين الأساسي" : "Primary Offline Terminal & Sync"}
          </h3>
          <form onSubmit={handleRegisterTerminal} className="flex gap-2 max-w-md text-xs">
            <input required value={terminalName} onChange={(e) => setTerminalName(e.target.value)} className="flex-1 bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
            <button type="submit" className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold">Register Primary</button>
          </form>
          <div className="space-y-2 text-xs">
            {terminals.map((tm) => (
              <div key={tm.id} className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-bold text-white">{tm.name} {tm.is_primary ? "★" : ""}</div>
                  <div className="text-slate-400 font-mono">{tm.terminal_id} • Last sync: {tm.last_sync_at ? formatDateTime(tm.last_sync_at, lang) : "Never"}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSyncTerminal(tm.terminal_id)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 9. Data Management & Sensitive Operations Zone */}
      {activeTab === "data" && (
        <div className="space-y-4">
          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-cyan-400" />
              JSON Backup & Restore
            </h3>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Export Tenant Backup (.json)
            </button>

            <textarea
              rows={4}
              placeholder="Paste JSON backup payload to preview or restore..."
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl p-3 text-xs font-mono"
            />
            <div className="flex gap-2 text-xs">
              <button type="button" onClick={handlePreviewImport} className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-200 font-bold">
                Preview Import
              </button>
              <button type="button" onClick={handleApplyImport} className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold inline-flex items-center gap-1">
                <Upload className="w-3.5 h-3.5" />
                Apply Import
              </button>
            </div>
            {importPreview && (
              <div className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 text-xs text-cyan-300 font-mono">
                {JSON.stringify(importPreview)}
              </div>
            )}
          </div>

          <div className="bg-rose-950/20 border border-rose-500/40 rounded-2xl p-5 space-y-3 text-xs">
            <h3 className="font-bold text-rose-300 flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              Sensitive Operations Zone
            </h3>
            <input
              placeholder='Type "WIPE BILLING" or "FACTORY RESET"'
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              className="w-full max-w-md bg-[#0b0f19] border border-rose-500/40 rounded-xl px-3 py-2"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  await apiFetch("/api/v1/data/cleanup-90d", { method: "POST" });
                  setNotice("90-day cleanup completed");
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500/20 text-amber-300 font-bold"
              >
                Cleanup &gt; 90 Days
              </button>
              <button
                type="button"
                onClick={() => handleDestructive("/api/v1/data/wipe-billing", "WIPE BILLING")}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 text-rose-300 font-bold"
              >
                Wipe Billing
              </button>
              <button
                type="button"
                onClick={() => handleDestructive("/api/v1/data/factory-reset", "FACTORY RESET")}
                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white font-bold"
              >
                Factory Reset
              </button>
            </div>
          </div>
        </div>
      )}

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

      {priceHistDevice && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white">{priceHistDevice.name} — Price History</h3>
              <button onClick={() => setPriceHistDevice(null)} className="text-slate-400 hover:text-white">✕</button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {priceHistory.map((ph) => (
                <div key={ph.id} className="p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800 flex justify-between">
                  <div>
                    <div className="text-white font-semibold">{ph.changed_by_id}</div>
                    <div className="text-slate-400">{formatDateTime(ph.created_at, lang)}</div>
                  </div>
                  <div className="text-cyan-300 font-mono text-end">
                    S: {ph.single_rate} / M: {ph.multi_rate}
                  </div>
                </div>
              ))}
              {priceHistory.length === 0 && <div className="text-slate-500">—</div>}
            </div>
          </div>
        </div>
      )}

      {/* Edit Station Modal */}
      {editDevice && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditDevice} className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-white text-sm">Edit Station</h3>
              <button type="button" onClick={() => setEditDevice(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input required value={editDevName} onChange={(e) => setEditDevName(e.target.value)} placeholder="Station Name" className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
            <select value={editDevType} onChange={(e) => setEditDevType(e.target.value)} className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2">
              {(deviceTypes.length > 0 ? deviceTypes.map((dt) => dt.name) : ["PS5", "VIP", "PS4", "PC", "BILLIARDS"]).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <input type="number" step="0.01" required value={editRateSingle} onChange={(e) => setEditRateSingle(e.target.value)} placeholder="Single" className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-2" />
              <input type="number" step="0.01" required value={editRateMulti} onChange={(e) => setEditRateMulti(e.target.value)} placeholder="Multi" className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-2" />
              <input type="number" step="0.01" required value={editRateMatch} onChange={(e) => setEditRateMatch(e.target.value)} placeholder="Match" className="bg-[#0b0f19] border border-slate-700 rounded-xl px-2.5 py-2" />
            </div>
            <label className="flex items-center gap-2 text-slate-300">
              <input type="checkbox" checked={editSupportsMatches} onChange={(e) => setEditSupportsMatches(e.target.checked)} />
              <span>Supports matches</span>
            </label>
            <button type="submit" className="w-full py-2 rounded-xl bg-cyan-500 text-slate-950 font-extrabold">
              {t("save")}
            </button>
          </form>
        </div>
      )}

      {/* Edit Staff Modal */}
      {editUser && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditUser} className="w-full max-w-lg bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-white text-sm">Edit Account — @{editUser.username}</h3>
              <button type="button" onClick={() => setEditUser(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input required value={editUserName} onChange={(e) => setEditUserName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2" />
              <select value={editUserRole} onChange={(e) => setEditUserRole(e.target.value as UserRole)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2">
                <option value="staff">Staff</option>
                <option value="cashier">{t("cashier")}</option>
                <option value="manager">{t("manager")}</option>
                <option value="custom">Custom</option>
                <option value="owner">{t("owner")}</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-slate-300">
              <input type="checkbox" checked={editUserActive} onChange={(e) => setEditUserActive(e.target.checked)} />
              <span>Active account</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {ALL_PERMISSION_KEYS.map((pk) => (
                <label key={pk} className="flex items-center gap-1.5 p-1.5 rounded-lg bg-[#0b0f19] border border-slate-800">
                  <input
                    type="checkbox"
                    checked={editUserPerms.includes(pk)}
                    onChange={() =>
                      setEditUserPerms((prev) => (prev.includes(pk) ? prev.filter((x) => x !== pk) : [...prev, pk]))
                    }
                  />
                  <span>{pk}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="w-full py-2 rounded-xl bg-emerald-500 text-slate-950 font-extrabold">
              {t("save")}
            </button>
          </form>
        </div>
      )}

      {/* Audit Detail Modal */}
      {auditDetail && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-white font-mono">{auditDetail.action}</h3>
              <button type="button" onClick={() => setAuditDetail(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-slate-400">
              {auditDetail.actor_name} • {formatDateTime(auditDetail.created_at, lang)} • {auditDetail.entity_type} ({auditDetail.entity_id})
            </div>
            <pre className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 text-cyan-300 overflow-x-auto max-h-64">
              {auditDetail.payload_json}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
