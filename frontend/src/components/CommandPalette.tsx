import { useEffect, useState } from "react";
import { Gamepad2, LayoutGrid, Search, Users, X } from "lucide-react";
import type { Customer, DeviceFloor, Lang } from "../types";
import type { NavTab } from "./Layout";

interface CommandPaletteProps {
  open: boolean;
  lang: Lang;
  devices: DeviceFloor[];
  customers: Customer[];
  availableTabs: Array<{ id: NavTab; label: string }>;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
}

export function CommandPalette({
  open,
  lang,
  devices,
  customers,
  availableTabs,
  onClose,
  onNavigate,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchedTabs = availableTabs.filter((t) => t.label.toLowerCase().includes(q) || t.id.includes(q));
  const matchedDevices = devices.filter((d) => d.name.toLowerCase().includes(q) || d.device_type.toLowerCase().includes(q)).slice(0, 6);
  const matchedCustomers = customers.filter((c) => c.name.toLowerCase().includes(q) || (c.phone || "").includes(q)).slice(0, 6);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-20 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-[#131a2a] border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-cyan-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === "ar" ? "ابحث عن صفحة، جهاز، أو عميل..." : "Search pages, stations, or customers..."}
            className="flex-1 bg-transparent text-sm text-white focus:outline-none"
          />
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-3 space-y-3 text-xs">
          {matchedTabs.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] uppercase text-slate-500 px-2">Pages</div>
              {matchedTabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    onNavigate(tab.id);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-slate-800 text-slate-200 text-start"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="font-semibold">{tab.label}</span>
                </button>
              ))}
            </div>
          )}

          {matchedDevices.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] uppercase text-slate-500 px-2">Stations</div>
              {matchedDevices.map((d) => (
                <button
                  key={d.id}
                  onClick={() => {
                    onNavigate("floor");
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-slate-800 text-slate-200"
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <Gamepad2 className="w-3.5 h-3.5 text-indigo-400" />
                    {d.name}
                  </span>
                  <span className="text-slate-400">{d.status}</span>
                </button>
              ))}
            </div>
          )}

          {matchedCustomers.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] uppercase text-slate-500 px-2">Customers</div>
              {matchedCustomers.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    onNavigate("customers");
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-slate-800 text-slate-200"
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <Users className="w-3.5 h-3.5 text-emerald-400" />
                    {c.name}
                  </span>
                  <span className="text-slate-400">{c.phone || "—"}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
