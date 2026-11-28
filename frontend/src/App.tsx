import { useCallback, useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { apiFetch, useFloorWebSocket } from "./api/client";
import { Layout, type NavTab } from "./components/Layout";
import { OpenCloseShiftModal } from "./components/OpenCloseShiftModal";
import { getT } from "./i18n/translations";
import { CustomersPage } from "./pages/CustomersPage";
import { FloorPage } from "./pages/FloorPage";
import { GuestQrOrderPage } from "./pages/GuestQrOrderPage";
import { InventoryPage } from "./pages/InventoryPage";
import { LoginPage } from "./pages/LoginPage";
import { PosPage } from "./pages/PosPage";
import { ReportsPage } from "./pages/ReportsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ShiftsExpensesPage } from "./pages/ShiftsExpensesPage";
import type {
  AuthResponse,
  Customer,
  DeviceFloor,
  InventoryItem,
  Lang,
  MenuCategory,
  MenuItem,
  ShiftBrief,
  TenantInfo,
  User,
} from "./types";

function extractQrTokenFromPath(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/order\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

interface QrAlertBanner {
  id: number;
  deviceName: string;
  itemsSummary: string;
  note?: string | null;
}

function playNotificationBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // ignore audio restrictions
  }
}

export default function App() {
  const [lang, setLang] = useState<Lang>("ar");
  const guestQrToken = extractQrTokenFromPath();
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [activeShift, setActiveShift] = useState<ShiftBrief | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(!guestQrToken);
  const [qrAlert, setQrAlert] = useState<QrAlertBanner | null>(null);

  const [tab, setTab] = useState<NavTab>("floor");
  const [showShiftModal, setShowShiftModal] = useState(false);

  const [devices, setDevices] = useState<DeviceFloor[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);

  useEffect(() => {
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [devs, menu, inv, custs, me] = await Promise.all([
        apiFetch<DeviceFloor[]>("/api/v1/devices"),
        apiFetch<{ categories: MenuCategory[]; items: MenuItem[] }>("/api/v1/menu"),
        apiFetch<InventoryItem[]>("/api/v1/inventory"),
        apiFetch<Customer[]>("/api/v1/customers"),
        apiFetch<AuthResponse>("/api/v1/auth/me"),
      ]);
      setDevices(devs);
      setCategories(menu.categories);
      setMenuItems(menu.items);
      setInventory(inv);
      setCustomers(custs);
      setActiveShift(me.active_shift);
    } catch {
      // handled gracefully if session expired
    }
  }, []);

  useEffect(() => {
    if (guestQrToken) return;
    apiFetch<AuthResponse>("/api/v1/auth/me")
      .then((auth) => {
        setUser(auth.user);
        setTenant(auth.tenant);
        setActiveShift(auth.active_shift);
        return loadWorkspaceData();
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setCheckingAuth(false));
  }, [guestQrToken, loadWorkspaceData]);

  useFloorWebSocket(Boolean(user) && !guestQrToken, (evt) => {
    if (evt.event === "qr_order_created" && evt.payload && typeof evt.payload === "object") {
      const p = evt.payload as {
        device_name?: string;
        customer_note?: string | null;
        items?: Array<{ name: string; qty: number }>;
      };
      const itemsSummary = (p.items || []).map((i) => `${i.qty}× ${i.name}`).join(", ");
      setQrAlert({
        id: Date.now(),
        deviceName: p.device_name || "",
        itemsSummary,
        note: p.customer_note,
      });
      playNotificationBeep();
    }
    loadWorkspaceData();
  });

  const handleLoginSuccess = (auth: AuthResponse) => {
    setUser(auth.user);
    setTenant(auth.tenant);
    setActiveShift(auth.active_shift);
    setTab("floor");
    loadWorkspaceData();
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setActiveShift(null);
    }
  };

  if (guestQrToken) {
    return (
      <GuestQrOrderPage
        qrToken={guestQrToken}
        lang={lang}
        onToggleLang={() => setLang((l) => (l === "ar" ? "en" : "ar"))}
      />
    );
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#0b0f19] flex items-center justify-center text-cyan-400 font-bold">
        PS-Cafe-Pro...
      </div>
    );
  }

  if (!user || !tenant) {
    return (
      <LoginPage
        lang={lang}
        onToggleLang={() => setLang((l) => (l === "ar" ? "en" : "ar"))}
        onSuccess={handleLoginSuccess}
      />
    );
  }

  const lowStockCount = inventory.filter((i) => i.is_low_stock).length;

  return (
    <Layout
      user={user}
      tenant={tenant}
      activeShift={activeShift}
      lowStockCount={lowStockCount}
      activeTab={tab}
      lang={lang}
      onSelectTab={setTab}
      onToggleLang={() => setLang((l) => (l === "ar" ? "en" : "ar"))}
      onOpenShiftModal={() => setShowShiftModal(true)}
      onLogout={handleLogout}
    >
      {qrAlert && (
        <div className="mb-4 p-3.5 rounded-2xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm">
            <Bell className="w-5 h-5 text-cyan-400 shrink-0 animate-bounce" />
            <div>
              <span className="font-extrabold text-cyan-300 me-2">
                {getT(lang)("incomingQrOrder")} ({qrAlert.deviceName}):
              </span>
              <span>{qrAlert.itemsSummary}</span>
              {qrAlert.note ? <span className="text-amber-300 ms-2">"{qrAlert.note}"</span> : null}
            </div>
          </div>
          <button onClick={() => setQrAlert(null)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {tab === "floor" && (
        <FloorPage
          devices={devices}
          menuItems={menuItems}
          customers={customers}
          cafeName={tenant.name}
          cashierName={user.name}
          userRole={user.role}
          currency={tenant.currency}
          lang={lang}
          onRefresh={loadWorkspaceData}
        />
      )}
      {tab === "pos" && (
        <PosPage
          categories={categories}
          menuItems={menuItems}
          userRole={user.role}
          currency={tenant.currency}
          lang={lang}
          onOrderCompleted={loadWorkspaceData}
        />
      )}
      {tab === "inventory" && (
        <InventoryPage
          inventory={inventory}
          categories={categories}
          menuItems={menuItems}
          userRole={user.role}
          currency={tenant.currency}
          lang={lang}
          onRefresh={loadWorkspaceData}
        />
      )}
      {tab === "shifts" && (
        <ShiftsExpensesPage
          currency={tenant.currency}
          lang={lang}
          onOpenShiftModal={() => setShowShiftModal(true)}
        />
      )}
      {tab === "customers" && (
        <CustomersPage
          customers={customers}
          currency={tenant.currency}
          lang={lang}
          onRefresh={loadWorkspaceData}
        />
      )}
      {tab === "reports" && <ReportsPage currency={tenant.currency} lang={lang} />}
      {tab === "settings" && (
        <SettingsPage
          devices={devices}
          cafeName={tenant.name}
          currency={tenant.currency}
          lang={lang}
          onRefresh={loadWorkspaceData}
        />
      )}

      {showShiftModal && (
        <OpenCloseShiftModal
          lang={lang}
          currency={tenant.currency}
          activeShift={activeShift}
          onClose={() => setShowShiftModal(false)}
          onCompleted={() => {
            setShowShiftModal(false);
            loadWorkspaceData();
          }}
        />
      )}
    </Layout>
  );
}
