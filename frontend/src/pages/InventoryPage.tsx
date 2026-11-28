import { useState, type FormEvent } from "react";
import { AlertTriangle, Package, Plus } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { InventoryItem, Lang, MenuCategory, MenuItem, UserRole } from "../types";
import { formatMoney } from "../utils/format";

interface InventoryPageProps {
  inventory: InventoryItem[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  userRole: UserRole;
  currency: string;
  lang: Lang;
  onRefresh: () => void;
}

export function InventoryPage({
  inventory,
  categories,
  menuItems,
  userRole,
  currency,
  lang,
  onRefresh,
}: InventoryPageProps) {
  const t = getT(lang);
  const canEdit = userRole === "owner" || userRole === "manager";
  const [subTab, setSubTab] = useState<"stock" | "recipes">("stock");

  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [moveType, setMoveType] = useState<"purchase" | "adjustment">("purchase");
  const [qtyDelta, setQtyDelta] = useState("10");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [newNameAr, setNewNameAr] = useState("");
  const [newNameEn, setNewNameEn] = useState("");
  const [newPrice, setNewPrice] = useState("20");
  const [newCatId, setNewCatId] = useState(categories[0]?.id ?? "");
  const [newIngId, setNewIngId] = useState(inventory[0]?.id ?? "");
  const [newIngQty, setNewIngQty] = useState("1");

  const handleAdjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    setError(null);
    try {
      await apiFetch(`/api/v1/inventory/${adjustItem.id}/adjust`, {
        method: "POST",
        body: JSON.stringify({
          movement_type: moveType,
          qty_delta: qtyDelta,
          reason,
        }),
      });
      setAdjustItem(null);
      setReason("");
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleAddMenu = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/menu", {
        method: "POST",
        body: JSON.stringify({
          category_id: newCatId || categories[0]?.id,
          name_ar: newNameAr,
          name_en: newNameEn || newNameAr,
          price: newPrice,
          recipe_ingredients: newIngId ? [{ inventory_item_id: newIngId, qty_required: newIngQty }] : [],
        }),
      });
      setNewNameAr("");
      setNewNameEn("");
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <Package className="w-5 h-5 text-cyan-400" />
          {t("navInventory")}
        </h2>
        <div className="flex gap-2">
          <button
            onClick={() => setSubTab("stock")}
            className={`px-4 py-2 rounded-xl text-xs font-bold border ${
              subTab === "stock" ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#131a2a] border-slate-800 text-slate-300"
            }`}
          >
            {t("inventoryStock")}
          </button>
          <button
            onClick={() => setSubTab("recipes")}
            className={`px-4 py-2 rounded-xl text-xs font-bold border ${
              subTab === "recipes" ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#131a2a] border-slate-800 text-slate-300"
            }`}
          >
            {t("menuRecipes")}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      {subTab === "stock" ? (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="text-xs text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 text-start">Item</th>
                <th className="py-2 text-start">Qty</th>
                <th className="py-2 text-start">Min</th>
                <th className="py-2 text-start">Unit Cost</th>
                <th className="py-2 text-start">Status</th>
                {canEdit && <th className="py-2 text-end">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {inventory.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 font-semibold text-white">{lang === "ar" ? inv.name_ar : inv.name_en}</td>
                  <td className="py-3 font-mono">
                    {inv.current_qty} {inv.unit}
                  </td>
                  <td className="py-3 font-mono text-slate-400">
                    {inv.min_threshold} {inv.unit}
                  </td>
                  <td className="py-3">{formatMoney(inv.unit_cost, currency, lang)}</td>
                  <td className="py-3">
                    {inv.is_low_stock ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-xs font-bold">
                        <AlertTriangle className="w-3 h-3" />
                        {t("lowStockAlert")}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-xs font-bold">OK</span>
                    )}
                  </td>
                  {canEdit && (
                    <td className="py-3 text-end">
                      <button
                        onClick={() => setAdjustItem(inv)}
                        className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300"
                      >
                        {t("purchaseRestock")}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4">
          {canEdit && (
            <form onSubmit={handleAddMenu} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
              <input
                required
                placeholder="اسم الصنف (عربي)"
                value={newNameAr}
                onChange={(e) => setNewNameAr(e.target.value)}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
              />
              <input
                placeholder="Name (EN)"
                value={newNameEn}
                onChange={(e) => setNewNameEn(e.target.value)}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
              />
              <select
                value={newCatId || categories[0]?.id}
                onChange={(e) => setNewCatId(e.target.value)}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {lang === "ar" ? c.name_ar : c.name_en}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                required
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
              />
              <div className="flex gap-1">
                <select
                  value={newIngId || inventory[0]?.id}
                  onChange={(e) => setNewIngId(e.target.value)}
                  className="flex-1 bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-2 text-xs"
                >
                  {inventory.map((i) => (
                    <option key={i.id} value={i.id}>
                      {lang === "ar" ? i.name_ar : i.name_en}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={newIngQty}
                  onChange={(e) => setNewIngQty(e.target.value)}
                  className="w-16 bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-2 text-xs"
                />
              </div>
              <button type="submit" className="py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1">
                <Plus className="w-4 h-4" />
                {t("save")}
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {menuItems.map((m) => (
              <div key={m.id} className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800 space-y-2">
                <div className="flex justify-between items-start">
                  <div className="font-bold text-white">{lang === "ar" ? m.name_ar : m.name_en}</div>
                  <div className="font-extrabold text-cyan-300">{formatMoney(m.price, currency, lang)}</div>
                </div>
                <div className="flex gap-4 text-xs text-slate-400">
                  <span>{t("cogs")}: {formatMoney(m.unit_cogs, currency, lang)}</span>
                  <span className="text-emerald-400 font-semibold">{t("profitMargin")}: {formatMoney(m.profit_margin, currency, lang)}</span>
                </div>
                <div className="pt-2 border-t border-slate-800 text-xs text-slate-400 space-y-1">
                  {m.recipe_ingredients.map((r) => (
                    <div key={r.inventory_item_id} className="flex justify-between">
                      <span>{lang === "ar" ? r.name_ar : r.name_en}</span>
                      <span>{r.qty_required} {r.unit}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {adjustItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handleAdjust} className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white">{lang === "ar" ? adjustItem.name_ar : adjustItem.name_en}</h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMoveType("purchase")}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  moveType === "purchase" ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#0b0f19] border-slate-700"
                }`}
              >
                {t("purchaseRestock")}
              </button>
              <button
                type="button"
                onClick={() => setMoveType("adjustment")}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  moveType === "adjustment" ? "bg-amber-500 text-slate-950 border-amber-400" : "bg-[#0b0f19] border-slate-700"
                }`}
              >
                {t("stockAdjustment")}
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              required
              value={qtyDelta}
              onChange={(e) => setQtyDelta(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder={t("notes")}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setAdjustItem(null)} className="flex-1 py-2 rounded-xl bg-slate-800">
                {t("cancel")}
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold">
                {t("confirm")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
