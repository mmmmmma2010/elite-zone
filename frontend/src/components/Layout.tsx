import type { ReactNode } from "react";
import {
  AlertTriangle,
  BarChart3,
  Clock,
  Coffee,
  Crown,
  Gamepad2,
  Landmark,
  LogOut,
  Package,
  Search,
  Settings,
  Shield,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { getT } from "../i18n/translations";
import type { Lang, ShiftBrief, Subscription, TenantInfo, User } from "../types";

export type NavTab =
  | "floor"
  | "pos"
  | "inventory"
  | "shifts"
  | "finance"
  | "customers"
  | "reports"
  | "pricing"
  | "super_admin"
  | "settings";

interface LayoutProps {
  user: User;
  tenant: TenantInfo;
  activeShift: ShiftBrief | null;
  subscription: Subscription | null;
  impersonating: boolean;
  connState: "online" | "checking" | "offline";
  lowStockCount: number;
  pendingQrCount: number;
  activeTab: NavTab;
  lang: Lang;
  trialDismissed: boolean;
  onDismissTrial: () => void;
  onExitImpersonation: () => void;
  onOpenCommandPalette: () => void;
  onSelectTab: (tab: NavTab) => void;
  onToggleLang: () => void;
  onOpenShiftModal: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function getVisibleNavItems(user: User, lang: Lang): Array<{ id: NavTab; label: string; icon: typeof Gamepad2 }> {
  const t = getT(lang);
  const perms = new Set(user.permissions || []);
  const isAdmin = ["owner", "admin", "super_admin"].includes(user.role);

  const all: Array<{ id: NavTab; label: string; icon: typeof Gamepad2; show: boolean }> = [
    { id: "floor", label: t("navFloor"), icon: Gamepad2, show: isAdmin || perms.has("dashboard_sessions") },
    { id: "pos", label: t("navPos"), icon: Coffee, show: isAdmin || perms.has("cafeteria") },
    { id: "inventory", label: t("navInventory"), icon: Package, show: isAdmin || perms.has("inventory") || perms.has("cafeteria") },
    { id: "shifts", label: t("navShifts"), icon: Wallet, show: isAdmin || perms.has("shift_management") },
    { id: "finance", label: t("navFinance"), icon: Landmark, show: isAdmin || perms.has("finance") },
    { id: "customers", label: t("navCustomers"), icon: Users, show: isAdmin || perms.has("dashboard_sessions") },
    { id: "reports", label: t("navReports"), icon: BarChart3, show: isAdmin || perms.has("reports") },
    { id: "pricing", label: t("navPricing"), icon: Crown, show: isAdmin || perms.has("system_settings") },
    { id: "settings", label: t("navSettings"), icon: Settings, show: isAdmin || perms.has("devices_rates") || perms.has("staff") || perms.has("system_settings") },
    { id: "super_admin", label: t("navSuperAdmin"), icon: Shield, show: user.role === "super_admin" },
  ];
  return all.filter((i) => i.show).map(({ id, label, icon }) => ({ id, label, icon }));
}

export function Layout({
  user,
  tenant,
  activeShift,
  subscription,
  impersonating,
  connState,
  lowStockCount,
  pendingQrCount,
  activeTab,
  lang,
  trialDismissed,
  onDismissTrial,
  onExitImpersonation,
  onOpenCommandPalette,
  onSelectTab,
  onToggleLang,
  onOpenShiftModal,
  onLogout,
  children,
}: LayoutProps) {
  const t = getT(lang);
  const navItems = getVisibleNavItems(user, lang);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#0b0f1a] text-slate-100">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#111726] border-b lg:border-b-0 lg:border-e border-slate-800 flex flex-col shrink-0">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Gamepad2 className="w-6 h-6" />
            </div>
            <div>
              <div className="font-extrabold text-white leading-tight">{tenant.name}</div>
              <div className="text-[11px] text-emerald-400 flex items-center gap-1 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {t("liveSync")}
              </div>
            </div>
          </div>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                  active
                    ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
                {item.id === "floor" && pendingQrCount > 0 && (
                  <span className="ms-auto px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-amber-500 text-slate-950">
                    {pendingQrCount}
                  </span>
                )}
                {item.id === "inventory" && lowStockCount > 0 && (
                  <span className="ms-auto px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-500 text-white">
                    {lowStockCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto p-4 border-t border-slate-800 hidden lg:block space-y-3">
          <div className="text-xs text-slate-400">
            <div className="font-bold text-slate-200">{user.name}</div>
            <div className="uppercase tracking-wider text-[10px] text-cyan-400 mt-0.5">{t(user.role)}</div>
          </div>
          <button
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300 text-xs font-semibold transition"
          >
            <LogOut className="w-4 h-4" />
            {t("logout")}
          </button>
          <div className="text-[10px] text-center text-slate-500">{t("versionTag")}</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {impersonating && (
          <div className="bg-amber-500/20 border-b border-amber-500/40 px-4 py-2 flex items-center justify-between text-xs text-amber-200">
            <span className="font-bold">Impersonating Tenant: {tenant.name}</span>
            <button
              onClick={onExitImpersonation}
              className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold"
            >
              {t("exitImpersonation")}
            </button>
          </div>
        )}

        {subscription?.status === "TRIAL" && !trialDismissed && (
          <div className="bg-indigo-500/15 border-b border-indigo-500/30 px-4 py-2 flex items-center justify-between text-xs text-indigo-200">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-400" />
              <span>
                {t("trialBannerText")} <strong>{subscription.days_remaining ?? 7}</strong>
              </span>
              <button
                onClick={() => onSelectTab("pricing")}
                className="underline font-bold text-cyan-300 ms-2"
              >
                {t("navPricing")}
              </button>
            </div>
            <button onClick={onDismissTrial} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <header className="h-16 bg-[#111726]/80 backdrop-blur border-b border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              onClick={onOpenShiftModal}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                activeShift
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25"
                  : "bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25 animate-pulse"
              }`}
            >
              <Clock className="w-4 h-4" />
              {activeShift ? `${t("shiftActiveBadge")} — ${t("shiftClose")}` : `${t("shiftClosedBadge")} — ${t("shiftOpen")}`}
            </button>

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
                connState === "online"
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                  : connState === "checking"
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                    : "bg-rose-500/15 border-rose-500/40 text-rose-300"
              }`}
            >
              {connState === "offline" ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              {connState === "online" ? t("onlineLabel") : connState === "checking" ? t("checkingLabel") : t("offlineLabel")}
            </span>

            {lowStockCount > 0 && (
              <button
                onClick={() => onSelectTab("inventory")}
                className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {lowStockCount} {t("lowStockAlert")}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onOpenCommandPalette}
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{t("searchShortcut")}</span>
            </button>
            <button
              onClick={onToggleLang}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
            >
              {lang === "ar" ? "EN" : "عربي"}
            </button>
            <button
              onClick={onLogout}
              className="lg:hidden p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-rose-300"
              title={t("logout")}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
