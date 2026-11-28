import { useCallback, useEffect, useState } from "react";
import { apiFetch, useFloorWebSocket } from "./api/client";
import { Layout, type NavTab } from "./components/Layout";
import { OpenCloseShiftModal } from "./components/OpenCloseShiftModal";
import { CustomersPage } from "./pages/CustomersPage";
import { FloorPage } from "./pages/FloorPage";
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

export default function App() {
  const [lang, setLang] = useState<Lang>("ar");
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [activeShift, setActiveShift] = useState<ShiftBrief | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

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
  }, [loadWorkspaceData]);

  useFloorWebSocket(Boolean(user), () => {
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
