import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Gamepad2, X } from "lucide-react";
import { apiFetch, useFloorWebSocket } from "./api/client";
import { CommandPalette } from "./components/CommandPalette";
import { getVisibleNavItems, Layout, type NavTab } from "./components/Layout";
import { OpenCloseShiftModal } from "./components/OpenCloseShiftModal";
import { getT } from "./i18n/translations";
import { CustomersPage } from "./pages/CustomersPage";
import { FinancePage } from "./pages/FinancePage";
import { FloorPage } from "./pages/FloorPage";
import { GuestQrOrderPage } from "./pages/GuestQrOrderPage";
import { InventoryPage } from "./pages/InventoryPage";
import { LoginPage } from "./pages/LoginPage";
import { PosPage } from "./pages/PosPage";
import { ReportsPage } from "./pages/ReportsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ShiftsExpensesPage } from "./pages/ShiftsExpensesPage";
import { SuperAdminPage } from "./pages/SuperAdminPage";
import type {
  AuthResponse,
  Customer,
  DeviceFloor,
  InventoryItem,
  Lang,
  MenuCategory,
  MenuItem,
  Order,
  RewardRule,
  ShiftBrief,
  TenantInfo,
  ThemeMode,
  User,
} from "./types";

function extractQrTokenFromPath(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/(?:order|menu)\/([^/]+)\/?$/);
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
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("ps_cafe_theme");
      if (saved === "light" || saved === "dark") return saved;
    }
    return "dark";
  });
  const guestQrToken = extractQrTokenFromPath();
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [activeShift, setActiveShift] = useState<ShiftBrief | null>(null);
  const [impersonating, setImpersonating] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(!guestQrToken);
  const [qrAlert, setQrAlert] = useState<QrAlertBanner | null>(null);

  const [tab, setTab] = useState<NavTab>("floor");
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [connState, setConnState] = useState<"online" | "checking" | "offline">("online");

  const [devices, setDevices] = useState<DeviceFloor[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [rewards, setRewards] = useState<RewardRule[]>([]);
  const [pendingOrders, setPendingOrders] = useState<Order[]>([]);

  useEffect(() => {
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("ps_cafe_theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.pathname === "/sign-up") {
      window.history.replaceState(null, "", "/");
    }
  }, []);

  useEffect(() => {
    if (!user || guestQrToken) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [user, guestQrToken]);

  useEffect(() => {
    if (guestQrToken) return;
    let cancelled = false;
    const checkProbe = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (!cancelled) setConnState("offline");
        return;
      }
      try {
        if (!cancelled) setConnState((prev) => (prev === "offline" ? "checking" : prev));
        await apiFetch("/api/v1/health/offline-probe");
        if (!cancelled) setConnState("online");
      } catch {
        if (!cancelled) setConnState("offline");
      }
    };
    checkProbe();
    const id = window.setInterval(checkProbe, 30000);
    window.addEventListener("online", checkProbe);
    const onOffline = () => setConnState("offline");
    window.addEventListener("offline", onOffline);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener("online", checkProbe);
      window.removeEventListener("offline", onOffline);
    };
  }, [guestQrToken]);

  const inFlightRefreshRef = useRef<Promise<void> | null>(null);
  const pendingRefreshRef = useRef(false);
  const lastRefreshAtRef = useRef(0);
  const wsRefreshTimerRef = useRef<number | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    if (inFlightRefreshRef.current) {
      pendingRefreshRef.current = true;
      return inFlightRefreshRef.current;
    }

    const run = (async () => {
      try {
        do {
          pendingRefreshRef.current = false;
          const [devs, menu, inv, custs, me, rwd, pend] = await Promise.all([
            apiFetch<DeviceFloor[]>("/api/v1/devices"),
            apiFetch<{ categories: MenuCategory[]; items: MenuItem[] }>("/api/v1/menu"),
            apiFetch<InventoryItem[]>("/api/v1/inventory"),
            apiFetch<Customer[]>("/api/v1/customers"),
            apiFetch<AuthResponse>("/api/v1/auth/me"),
            apiFetch<RewardRule[]>("/api/v1/rewards").catch(() => []),
            apiFetch<Order[]>("/api/v1/orders?status=pending").catch(() => []),
          ]);
          setDevices(devs);
          setCategories(menu.categories);
          setMenuItems(menu.items);
          setInventory(inv);
          setCustomers(custs);
          setTenant(me.tenant);
          setActiveShift(me.active_shift);
          setImpersonating(Boolean(me.impersonating));
          setRewards(rwd);
          setPendingOrders(pend.filter((o) => o.status === "pending"));
          lastRefreshAtRef.current = Date.now();
        } while (pendingRefreshRef.current);
      } catch {
        // handled gracefully if session expired
      } finally {
        inFlightRefreshRef.current = null;
      }
    })();

    inFlightRefreshRef.current = run;
    return run;
  }, []);

  const scheduleWsRefresh = useCallback(() => {
    if (Date.now() - lastRefreshAtRef.current < 350) {
      return;
    }
    if (wsRefreshTimerRef.current) {
      window.clearTimeout(wsRefreshTimerRef.current);
    }
    wsRefreshTimerRef.current = window.setTimeout(() => {
      wsRefreshTimerRef.current = null;
      loadWorkspaceData();
    }, 250);
  }, [loadWorkspaceData]);

  useEffect(() => {
    return () => {
      if (wsRefreshTimerRef.current) {
        window.clearTimeout(wsRefreshTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (guestQrToken) return;
    apiFetch<AuthResponse>("/api/v1/auth/me")
      .then((auth) => {
        setUser(auth.user);
        setTenant(auth.tenant);
        setActiveShift(auth.active_shift);
        setImpersonating(Boolean(auth.impersonating));
        if (auth.user.role === "super_admin" && !auth.impersonating) {
          setTab("super_admin");
        }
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
    scheduleWsRefresh();
  });

  const handleLoginSuccess = (auth: AuthResponse) => {
    setUser(auth.user);
    setTenant(auth.tenant);
    setActiveShift(auth.active_shift);
    setImpersonating(Boolean(auth.impersonating));
    setTab(auth.user.role === "super_admin" && !auth.impersonating ? "super_admin" : "floor");
    loadWorkspaceData();
  };

  const handleImpersonated = (auth: AuthResponse) => {
    setUser(auth.user);
    setTenant(auth.tenant);
    setActiveShift(auth.active_shift);
    setImpersonating(Boolean(auth.impersonating));
    setTab("floor");
    loadWorkspaceData();
  };

  const handleExitImpersonation = async () => {
    try {
      const auth = await apiFetch<AuthResponse>("/api/v1/platform/exit-impersonation", { method: "POST" });
      setUser(auth.user);
      setTenant(auth.tenant);
      setActiveShift(auth.active_shift);
      setImpersonating(Boolean(auth.impersonating));
      setTab("super_admin");
      loadWorkspaceData();
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setActiveShift(null);
      setImpersonating(false);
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
      <div className="min-h-screen bg-[#0b0f19] relative overflow-hidden flex items-center justify-center p-6">
        <div className="pointer-events-none absolute -top-24 -start-24 w-72 h-72 rounded-full bg-cyan-500/15 blur-3xl animate-ambient-float" />
        <div className="pointer-events-none absolute -bottom-24 -end-24 w-80 h-80 rounded-full bg-indigo-500/15 blur-3xl animate-ambient-float-slow" />
        <div className="relative z-10 flex flex-col items-center gap-4 animate-card-enter">
          <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-400 shadow-[0_0_30px_rgba(6,182,212,0.25)] animate-pulse">
            <Gamepad2 className="w-9 h-9" />
          </div>
          <div className="text-lg font-extrabold tracking-tight text-white">PS-Cafe-Pro</div>
          <div className="w-40 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-cyan-500 to-indigo-400 progress-sheen" />
          </div>
        </div>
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

  const lowStockCount =
    inventory.filter((i) => i.is_low_stock).length +
    menuItems.filter((m) => !m.made_to_order && m.stock_status !== "IN_STOCK").length;

  const visibleTabs = getVisibleNavItems(user, lang).map((i) => ({ id: i.id, label: i.label }));

  return (
    <Layout
      user={user}
      tenant={tenant}
      activeShift={activeShift}
      impersonating={impersonating}
      connState={connState}
      lowStockCount={lowStockCount}
      pendingQrCount={pendingOrders.length}
      activeTab={tab}
      lang={lang}
      theme={theme}
      onExitImpersonation={handleExitImpersonation}
      onOpenCommandPalette={() => setPaletteOpen(true)}
      onSelectTab={setTab}
      onToggleLang={() => setLang((l) => (l === "ar" ? "en" : "ar"))}
      onToggleTheme={(next) => setTheme(next)}
      onOpenShiftModal={() => setShowShiftModal(true)}
      onLogout={handleLogout}
    >
      {qrAlert && (
        <div className="mb-4 p-3.5 rounded-2xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-100 flex items-center justify-between gap-3 animate-banner-slide shadow-[0_8px_24px_-8px_rgba(6,182,212,0.3)]">
          <div className="flex items-center gap-2.5 text-sm">
            <span className="live-dot bg-cyan-400 text-cyan-400" />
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

      <div key={tab} className="animate-page-enter">
        {tab === "floor" && (
          <FloorPage
            devices={devices}
            menuItems={menuItems}
            customers={customers}
            rewards={rewards}
            pendingOrders={pendingOrders}
            activeShift={activeShift}
            tenant={tenant}
            user={user}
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
        {tab === "finance" && <FinancePage currency={tenant.currency} lang={lang} />}
        {tab === "customers" && (
          <CustomersPage
            customers={customers}
            currency={tenant.currency}
            lang={lang}
            onRefresh={loadWorkspaceData}
          />
        )}
        {tab === "reports" && <ReportsPage currency={tenant.currency} lang={lang} onRefresh={loadWorkspaceData} />}
        {tab === "super_admin" && (
          <SuperAdminPage lang={lang} onImpersonated={handleImpersonated} />
        )}
        {tab === "settings" && (
          <SettingsPage
            devices={devices}
            menuItems={menuItems}
            cafeName={tenant.name}
            currency={tenant.currency}
            lang={lang}
            onRefresh={loadWorkspaceData}
          />
        )}
      </div>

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

      <CommandPalette
        open={paletteOpen}
        lang={lang}
        devices={devices}
        customers={customers}
        availableTabs={visibleTabs}
        onClose={() => setPaletteOpen(false)}
        onNavigate={(nextTab) => {
          setTab(nextTab);
          setPaletteOpen(false);
        }}
      />
    </Layout>
  );
}
