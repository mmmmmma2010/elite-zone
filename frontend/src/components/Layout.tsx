import type { ReactNode } from "react";
import {
  AlertTriangle,
  BarChart3,
  Clock,
  Coffee,
  Gamepad2,
  LogOut,
  Package,
  Settings,
  Users,
  Wallet,
} from "lucide-react";
import { getT } from "../i18n/translations";
import type { Lang, ShiftBrief, TenantInfo, User } from "../types";

export type NavTab = "floor" | "pos" | "inventory" | "shifts" | "customers" | "reports" | "settings";

interface LayoutProps {
  user: User;
  tenant: TenantInfo;
  activeShift: ShiftBrief | null;
  lowStockCount: number;
  activeTab: NavTab;
  lang: Lang;
  onSelectTab: (tab: NavTab) => void;
  onToggleLang: () => void;
  onOpenShiftModal: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function Layout({
  user,
  tenant,
  activeShift,
  lowStockCount,
  activeTab,
  lang,
  onSelectTab,
  onToggleLang,
  onOpenShiftModal,
  onLogout,
  children,
}: LayoutProps) {
  const t = getT(lang);

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Gamepad2; roles: string[] }> = [
    { id: "floor", label: t("navFloor"), icon: Gamepad2, roles: ["owner", "manager", "cashier"] },
    { id: "pos", label: t("navPos"), icon: Coffee, roles: ["owner", "manager", "cashier"] },
    { id: "inventory", label: t("navInventory"), icon: Package, roles: ["owner", "manager", "cashier"] },
    { id: "shifts", label: t("navShifts"), icon: Wallet, roles: ["owner", "manager", "cashier"] },
    { id: "customers", label: t("navCustomers"), icon: Users, roles: ["owner", "manager", "cashier"] },
    { id: "reports", label: t("navReports"), icon: BarChart3, roles: ["owner", "manager"] },
    { id: "settings", label: t("navSettings"), icon: Settings, roles: ["owner"] },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#0b0f19] text-slate-100">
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

        <nav className="p-3 flex lg:flex-col gap-1.5 overflow-x-auto">
          {navItems
            .filter((item) => item.roles.includes(user.role))
            .map((item) => {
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
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-[#111726]/80 backdrop-blur border-b border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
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

            {lowStockCount > 0 && (
              <button
                onClick={() => onSelectTab("inventory")}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {lowStockCount} {t("lowStockAlert")}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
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
