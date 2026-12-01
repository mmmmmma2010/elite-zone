import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  Clock,
  Coffee,
  Crown,
  Gamepad2,
  Landmark,
  LogOut,
  MessageCircle,
  Moon,
  Package,
  Search,
  Settings,
  Shield,
  Sun,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { getT } from "../i18n/translations";
import type { Lang, ShiftBrief, Subscription, TenantInfo, ThemeMode, User } from "../types";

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
  theme?: ThemeMode;
  trialDismissed: boolean;
  onDismissTrial: () => void;
  onExitImpersonation: () => void;
  onOpenCommandPalette: () => void;
  onSelectTab: (tab: NavTab) => void;
  onToggleLang: () => void;
  onToggleTheme?: (next: ThemeMode) => void;
  onOpenShiftModal: () => void;
  onLogout: () => void;
  children: ReactNode;
}

type NavGroup = "operations" | "management" | "account";

export function getVisibleNavItems(
  user: User,
  lang: Lang,
): Array<{ id: NavTab; label: string; icon: typeof Gamepad2; group: NavGroup }> {
  const t = getT(lang);
  const perms = new Set(user.permissions || []);
  const isAdmin = ["owner", "admin", "super_admin"].includes(user.role);

  const all: Array<{
    id: NavTab;
    label: string;
    icon: typeof Gamepad2;
    group: NavGroup;
    show: boolean;
  }> = [
    { id: "floor", label: t("navFloor"), icon: Gamepad2, group: "operations", show: isAdmin || perms.has("dashboard_sessions") },
    { id: "pos", label: t("navPos"), icon: Coffee, group: "operations", show: isAdmin || perms.has("cafeteria") },
    { id: "customers", label: t("navCustomers"), icon: Users, group: "operations", show: isAdmin || perms.has("dashboard_sessions") },
    { id: "shifts", label: t("navShifts"), icon: Wallet, group: "operations", show: isAdmin || perms.has("shift_management") },
    { id: "finance", label: t("navFinance"), icon: Landmark, group: "management", show: isAdmin || perms.has("finance") },
    { id: "inventory", label: t("navInventory"), icon: Package, group: "management", show: isAdmin || perms.has("inventory") || perms.has("cafeteria") },
    { id: "reports", label: t("navReports"), icon: BarChart3, group: "management", show: isAdmin || perms.has("reports") },
    {
      id: "settings",
      label: t("navSettings"),
      icon: Settings,
      group: "management",
      show: isAdmin || perms.has("devices_rates") || perms.has("staff") || perms.has("system_settings"),
    },
    { id: "pricing", label: t("navPricing"), icon: Crown, group: "account", show: isAdmin || perms.has("system_settings") },
    { id: "super_admin", label: t("navSuperAdmin"), icon: Shield, group: "account", show: user.role === "super_admin" },
  ];
  return all.filter((i) => i.show).map(({ id, label, icon, group }) => ({ id, label, icon, group }));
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
  theme = "dark",
  trialDismissed,
  onDismissTrial,
  onExitImpersonation,
  onOpenCommandPalette,
  onSelectTab,
  onToggleLang,
  onToggleTheme,
  onOpenShiftModal,
  onLogout,
  children,
}: LayoutProps) {
  const t = getT(lang);
  const navItems = getVisibleNavItems(user, lang);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const groups: Array<{ id: NavGroup; heading: string }> = [
    { id: "operations", heading: t("navGroupOperations") },
    { id: "management", heading: t("navGroupManagement") },
    { id: "account", heading: t("navGroupAccount") },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#0b0f1a] text-slate-100">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#111726] border-b lg:border-b-0 lg:border-e border-slate-800 flex flex-col shrink-0">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 transition-transform duration-300 hover:scale-105 hover:shadow-[0_0_18px_rgba(6,182,212,0.3)]">
              <Gamepad2 className="w-6 h-6" />
            </div>
            <div>
              <div className="font-extrabold text-white leading-tight">{tenant.name}</div>
              <div className="text-[11px] text-emerald-400 flex items-center gap-1.5 mt-0.5">
                <span className="live-dot bg-emerald-400 text-emerald-400" />
                {t("liveSync")}
              </div>
            </div>
          </div>
        </div>

        <nav className="p-3 flex lg:flex-col gap-3 overflow-x-auto">
          {groups.map((grp) => {
            const grpItems = navItems.filter((i) => i.group === grp.id);
            if (grpItems.length === 0) return null;
            return (
              <div key={grp.id} className="flex lg:flex-col gap-1">
                <div className="hidden lg:block px-3 pt-1 pb-0.5 text-[10px] font-bold tracking-wider uppercase text-slate-500">
                  {grp.heading}
                </div>
                {grpItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => onSelectTab(item.id)}
                      className={`group relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                        active
                          ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shadow-[0_6px_18px_-8px_rgba(6,182,212,0.45)]"
                          : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
                      }`}
                    >
                      {active && (
                        <span className="hidden lg:block absolute start-0 top-2 bottom-2 w-1 rounded-e-full bg-cyan-400" />
                      )}
                      <Icon className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:scale-110" />
                      <span>{item.label}</span>
                      {item.id === "floor" && pendingQrCount > 0 && (
                        <span className="ms-auto px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-amber-500 text-slate-950 animate-pulse">
                          {pendingQrCount}
                        </span>
                      )}
                      {item.id === "inventory" && lowStockCount > 0 && (
                        <span className="ms-auto px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-500 text-white animate-pulse">
                          {lowStockCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="mt-auto p-4 border-t border-slate-800 hidden lg:block space-y-3">
          <a
            href="https://wa.me/201018536054?text=Hello%2C%20I%20need%20assistance%20with%20PS%20Cafe%20Pro."
            target="_blank"
            rel="noreferrer"
            className="card-interactive flex items-center gap-2.5 p-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-300 transition"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <div className="text-[11px] leading-tight">
              <div className="font-bold">{t("contactSupport")}</div>
              <div className="text-[10px] opacity-80">+20 101 853 6054</div>
            </div>
          </a>
          <div className="text-xs text-slate-400">
            <div className="font-bold text-slate-200">{user.name}</div>
            <div className="uppercase tracking-wider text-[10px] text-cyan-400 mt-0.5">{t(user.role)}</div>
          </div>
          <div className="text-[10px] text-center text-slate-500">
            {t("versionTag")} · {lang.toUpperCase()}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {impersonating && (
          <div className="bg-amber-500/20 border-b border-amber-500/40 px-4 py-2 flex items-center justify-between text-xs text-amber-200 animate-banner-slide">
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
          <div className="bg-indigo-500/15 border-b border-indigo-500/30 px-4 py-2 flex items-center justify-between text-xs text-indigo-200 animate-banner-slide">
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

        <header className="h-16 bg-[#111726]/80 backdrop-blur border-b border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <button
              onClick={onOpenShiftModal}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border transition ${
                activeShift
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25"
                  : "bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25 animate-pulse"
              }`}
            >
              {activeShift ? <span className="live-dot bg-emerald-400 text-emerald-400" /> : <Clock className="w-4 h-4" />}
              {activeShift ? `${t("shiftActiveBadge")} — ${t("shiftClose")}` : `${t("shiftClosedBadge")} — ${t("shiftOpen")}`}
            </button>

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                connState === "online"
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                  : connState === "checking"
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                    : "bg-rose-500/15 border-rose-500/40 text-rose-300"
              }`}
            >
              {connState === "online" ? (
                <span className="live-dot bg-emerald-400 text-emerald-400" />
              ) : connState === "checking" ? (
                <span className="live-dot bg-amber-400 text-amber-400" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" />
              )}
              {connState === "offline" ? null : <Wifi className="w-3.5 h-3.5" />}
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

            {/* Segmented Language Switcher */}
            <div className="inline-flex rounded-xl bg-slate-800/90 border border-slate-700 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => lang !== "en" && onToggleLang()}
                className={`px-2 py-1 rounded-lg transition ${
                  lang === "en" ? "bg-cyan-500 text-slate-950" : "text-slate-300"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => lang !== "ar" && onToggleLang()}
                className={`px-2 py-1 rounded-lg transition ${
                  lang === "ar" ? "bg-cyan-500 text-slate-950" : "text-slate-300"
                }`}
              >
                عربي
              </button>
            </div>

            {/* Segmented Light / Dark Mode Switch */}
            {onToggleTheme && (
              <div className="inline-flex rounded-xl bg-slate-800/90 border border-slate-700 p-0.5 text-[11px]">
                <button
                  type="button"
                  title={t("lightMode")}
                  onClick={() => onToggleTheme("light")}
                  className={`p-1.5 rounded-lg transition ${
                    theme === "light" ? "bg-amber-400 text-slate-950" : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t("darkMode")}
                  onClick={() => onToggleTheme("dark")}
                  className={`p-1.5 rounded-lg transition ${
                    theme === "dark" ? "bg-indigo-500 text-white" : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* User Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
              >
                <span className="max-w-[110px] truncate hidden sm:inline">{user.name}</span>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${userMenuOpen ? "rotate-180" : ""}`} />
              </button>
              {userMenuOpen && (
                <div className="animate-dropdown-in absolute end-0 mt-2 w-44 rounded-xl bg-[#131a2a] border border-slate-700 shadow-xl p-1.5 z-40 text-xs">
                  <div className="px-2.5 py-1.5 border-b border-slate-800 text-slate-400">
                    <div className="font-bold text-white truncate">{user.name}</div>
                    <div className="text-[10px] text-cyan-400">{t(user.role)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full mt-1 flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-300 hover:bg-rose-500/15 font-semibold"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    {t("logout")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
