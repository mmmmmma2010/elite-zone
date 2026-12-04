import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowLeftRight, Loader2, Package, Plus, Search } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { InventoryItem, Lang, MenuCategory, MenuItem, StockMovement, UserRole } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface InventoryPageProps {
  inventory: InventoryItem[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  userRole: UserRole;
  currency: string;
  lang: Lang;
  onRefresh: () => void | Promise<void>;
}

interface StockShortagesResponse {
  products: MenuItem[];
  raw_materials: InventoryItem[];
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
  const canEdit = userRole === "owner" || userRole === "manager" || userRole === "admin";
  const [subTab, setSubTab] = useState<"stock" | "recipes" | "shortages" | "movements">("stock");

  const [productSearch, setProductSearch] = useState("");
  const [productCatFilter, setProductCatFilter] = useState("ALL");
  const [productStatusFilter, setProductStatusFilter] = useState<"ALL" | "IN_STOCK" | "LOW" | "OUT_OF_STOCK">("ALL");

  const [shortages, setShortages] = useState<StockShortagesResponse | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);

  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [moveType, setMoveType] = useState<"purchase" | "adjustment">("purchase");
  const [qtyInput, setQtyInput] = useState("10");
  const [reason, setReason] = useState("");
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [restockBusyId, setRestockBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [catNameAr, setCatNameAr] = useState("");
  const [catNameEn, setCatNameEn] = useState("");

  const [newNameAr, setNewNameAr] = useState("");
  const [newNameEn, setNewNameEn] = useState("");
  const [newPrice, setNewPrice] = useState("20");
  const [newCatId, setNewCatId] = useState(categories[0]?.id ?? "");
  const [madeToOrder, setMadeToOrder] = useState(true);
  const [newStockQty, setNewStockQty] = useState("24");
  const [newMinStock, setNewMinStock] = useState("5");
  const [newIngId, setNewIngId] = useState(inventory[0]?.id ?? "");
  const [newIngQty, setNewIngQty] = useState("1");

  const loadAux = useCallback(async () => {
    try {
      const [sh, mv] = await Promise.all([
        apiFetch<StockShortagesResponse>("/api/v1/stock/shortages"),
        apiFetch<StockMovement[]>("/api/v1/stock/movements"),
      ]);
      setShortages(sh);
      setMovements(mv);
    } catch {
      // ignore if endpoint unavailable for role
    }
  }, []);

  useEffect(() => {
    if (subTab === "shortages" || subTab === "movements") {
      loadAux();
    }
  }, [subTab, loadAux]);

  const openAdjustModal = (inv: InventoryItem) => {
    setAdjustItem(inv);
    setMoveType("purchase");
    setQtyInput("10");
    setReason("");
    setAdjustError(null);
  };

  const handleAdjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    const num = Number(qtyInput);
    if (moveType === "adjustment") {
      if (qtyInput.trim() === "" || !Number.isFinite(num) || num < 0) {
        setAdjustError(
          lang === "ar"
            ? "يرجى إدخال العدد الفعلي الصحيح (0 أو أكثر)"
            : "Please enter a valid actual count (0 or more)",
        );
        return;
      }
    } else if (!qtyInput.trim() || !Number.isFinite(num) || num <= 0) {
      setAdjustError(
        lang === "ar"
          ? "كمية الشراء يجب أن تكون أكبر من صفر"
          : "Purchase quantity must be greater than 0",
      );
      return;
    }
    if (reason.trim().length < 2) {
      setAdjustError(
        lang === "ar"
          ? "يرجى كتابة سبب العملية (حرفين على الأقل)"
          : "Please enter a reason (at least 2 characters)",
      );
      return;
    }
    setAdjustError(null);
    setAdjustBusy(true);
    try {
      const body =
        moveType === "adjustment"
          ? { movement_type: "adjustment", actual_qty: num.toFixed(2), reason: reason.trim() }
          : { movement_type: "purchase", qty_delta: num.toFixed(2), reason: reason.trim() };
      await apiFetch(`/api/v1/inventory/${adjustItem.id}/adjust`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setAdjustItem(null);
      setReason("");
      await Promise.all([Promise.resolve(onRefresh()), loadAux()]);
    } catch (err) {
      setAdjustError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!catNameAr.trim()) {
      setError(lang === "ar" ? "يرجى إدخال اسم القسم" : "Please enter category name");
      return;
    }
    setError(null);
    try {
      await apiFetch("/api/v1/categories", {
        method: "POST",
        body: JSON.stringify({ name_ar: catNameAr.trim(), name_en: (catNameEn || catNameAr).trim() }),
      });
      setCatNameAr("");
      setCatNameEn("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleAddMenu = async (e: FormEvent) => {
    e.preventDefault();
    if (!newNameAr.trim()) {
      setError(lang === "ar" ? "يرجى إدخال اسم الصنف" : "Please enter item name");
      return;
    }
    const priceNum = Number(newPrice);
    if (!newPrice.trim() || !Number.isFinite(priceNum) || priceNum < 0) {
      setError(lang === "ar" ? "يرجى إدخال سعر صحيح" : "Please enter a valid price");
      return;
    }
    setError(null);
    try {
      await apiFetch("/api/v1/menu", {
        method: "POST",
        body: JSON.stringify({
          category_id: newCatId || categories[0]?.id,
          name_ar: newNameAr.trim(),
          name_en: (newNameEn || newNameAr).trim(),
          price: priceNum.toFixed(2),
          made_to_order: madeToOrder,
          stock_qty: madeToOrder ? 0 : Number(newStockQty) || 0,
          min_stock_threshold: madeToOrder ? 0 : Number(newMinStock) || 0,
          recipe_ingredients: madeToOrder && newIngId ? [{ inventory_item_id: newIngId, qty_required: newIngQty }] : [],
        }),
      });
      setNewNameAr("");
      setNewNameEn("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleRestockProduct = async (item: MenuItem, delta: number) => {
    setError(null);
    setRestockBusyId(item.id);
    try {
      await apiFetch(`/api/v1/menu/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ stock_qty: Math.max(0, item.stock_qty + delta) }),
      });
      await Promise.all([Promise.resolve(onRefresh()), loadAux()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setRestockBusyId(null);
    }
  };

  const formatMovementType = (mvType: string) => {
    if (mvType === "purchase") return t("movePurchase");
    if (mvType === "sale" || mvType === "sale_deduction") return t("moveSale");
    if (mvType === "void_restore") return t("moveVoidRestore");
    if (mvType === "adjustment") return t("moveAdjustment");
    return mvType;
  };

  const availableProductsCount = menuItems.filter((m) => m.made_to_order || m.stock_status === "IN_STOCK").length;
  const lowProductsCount = menuItems.filter((m) => !m.made_to_order && m.stock_status === "LOW").length;
  const outProductsCount = menuItems.filter((m) => !m.made_to_order && m.stock_status === "OUT_OF_STOCK").length;
  const shortagesCount =
    inventory.filter((i) => i.is_low_stock).length + lowProductsCount + outProductsCount;

  const filteredMenuItems = menuItems.filter((m) => {
    if (productCatFilter !== "ALL" && m.category_id !== productCatFilter) return false;
    const effStatus = m.made_to_order ? "IN_STOCK" : m.stock_status;
    if (productStatusFilter !== "ALL" && effStatus !== productStatusFilter) return false;
    const q = productSearch.trim().toLowerCase();
    if (q && !m.name_ar.toLowerCase().includes(q) && !m.name_en.toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <Package className="w-5 h-5 text-cyan-400" />
          {t("navInventory")}
        </h2>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["stock", `${t("inventoryStock")} (${inventory.length})`],
              ["recipes", `${t("menuRecipes")} (${menuItems.length})`],
              ["shortages", `${t("shortagesTab")} (${shortagesCount})`],
              ["movements", t("movementsTab")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold border ${
                subTab === id
                  ? "bg-cyan-500 text-slate-950 border-cyan-400"
                  : "bg-[#131a2a] border-slate-800 text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}

      {subTab === "stock" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="text-xs text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 text-start">{t("colItem")}</th>
                <th className="py-2 text-start">{t("colQty")}</th>
                <th className="py-2 text-start">{t("colMin")}</th>
                <th className="py-2 text-start">{t("colUnitCost")}</th>
                <th className="py-2 text-start">{t("colStatus")}</th>
                {canEdit && <th className="py-2 text-end">{t("colAction")}</th>}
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
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-xs font-bold">{t("statusOk")}</span>
                    )}
                  </td>
                  {canEdit && (
                    <td className="py-3 text-end">
                      <button
                        onClick={() => openAdjustModal(inv)}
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
      )}

      {subTab === "recipes" && (
        <div className="space-y-4">
          {/* Status KPI Filter Cards + Search + Category Filter */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {(
              [
                ["ALL", t("totalProducts"), menuItems.length, "border-slate-800 text-white"],
                ["IN_STOCK", t("availableNow"), availableProductsCount, "border-emerald-500/30 text-emerald-400"],
                ["LOW", t("lowStockAlert"), lowProductsCount, "border-amber-500/30 text-amber-300"],
                ["OUT_OF_STOCK", t("statusOutOfStock"), outProductsCount, "border-rose-500/30 text-rose-400"],
              ] as const
            ).map(([statusKey, title, count, cls]) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setProductStatusFilter(statusKey)}
                className={`p-3.5 rounded-2xl bg-[#131a2a] border text-start transition ${
                  productStatusFilter === statusKey ? "ring-2 ring-cyan-400 border-cyan-400" : cls
                }`}
              >
                <div className="text-[10px] uppercase text-slate-400">{title}</div>
                <div className="text-xl font-extrabold mt-1">{count}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
              <input
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder={lang === "ar" ? "ابحث في المنتجات..." : "Search products..."}
                className="w-full ps-8 pe-3 py-2 bg-[#131a2a] border border-slate-700 rounded-xl"
              />
            </div>
            <select
              value={productCatFilter}
              onChange={(e) => setProductCatFilter(e.target.value)}
              className="bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-2"
            >
              <option value="ALL">{t("all")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === "ar" ? c.name_ar : c.name_en}
                </option>
              ))}
            </select>
          </div>

          {canEdit && (
            <>
              <form noValidate onSubmit={handleAddCategory} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 flex flex-wrap gap-2 items-end">
                <div className="text-xs font-bold text-slate-300 self-center me-2">{t("category")}:</div>
                <input
                  placeholder="اسم القسم (عربي)"
                  value={catNameAr}
                  onChange={(e) => setCatNameAr(e.target.value)}
                  className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
                />
                <input
                  placeholder="Category (EN)"
                  value={catNameEn}
                  onChange={(e) => setCatNameEn(e.target.value)}
                  className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
                />
                <button type="submit" className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-xs flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" />
                  {t("save")}
                </button>
              </form>

              <form noValidate onSubmit={handleAddMenu} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
                <input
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
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs"
                />
                <label className="flex items-center gap-2 text-xs text-slate-300 px-2 py-2 bg-[#0b0f19] border border-slate-700 rounded-xl">
                  <input
                    type="checkbox"
                    checked={madeToOrder}
                    onChange={(e) => setMadeToOrder(e.target.checked)}
                  />
                  <span>{lang === "ar" ? "تحضير بالطلب" : "Made to Order"}</span>
                </label>

                {madeToOrder ? (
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
                ) : (
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min="0"
                      placeholder="Qty"
                      value={newStockQty}
                      onChange={(e) => setNewStockQty(e.target.value)}
                      className="w-1/2 bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder="Min"
                      value={newMinStock}
                      onChange={(e) => setNewMinStock(e.target.value)}
                      className="w-1/2 bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-2 text-xs"
                    />
                  </div>
                )}

                <button type="submit" className="sm:col-span-6 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1">
                  <Plus className="w-4 h-4" />
                  {t("save")}
                </button>
              </form>
            </>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredMenuItems.map((m) => (
              <div key={m.id} className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800 space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="font-bold text-white">{lang === "ar" ? m.name_ar : m.name_en}</div>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                        {m.made_to_order ? (lang === "ar" ? "تحضير بالطلب" : "Made to Order") : `${lang === "ar" ? "مخزون" : "Stock"}: ${m.stock_qty}`}
                      </span>
                      {!m.made_to_order && m.stock_status !== "IN_STOCK" && (
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                          {m.stock_status === "OUT_OF_STOCK" ? t("statusOutOfStock") : t("statusLow")}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="font-extrabold text-cyan-300">{formatMoney(m.price, currency, lang)}</div>
                </div>
                <div className="flex gap-4 text-xs text-slate-400">
                  <span>{t("cogs")}: {formatMoney(m.unit_cogs, currency, lang)}</span>
                  <span className="text-emerald-400 font-semibold">{t("profitMargin")}: {formatMoney(m.profit_margin, currency, lang)}</span>
                </div>
                {m.recipe_ingredients.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 text-xs text-slate-400 space-y-1">
                    {m.recipe_ingredients.map((r) => (
                      <div key={r.inventory_item_id} className="flex justify-between">
                        <span>{lang === "ar" ? r.name_ar : r.name_en}</span>
                        <span>{r.qty_required} {r.unit}</span>
                      </div>
                    ))}
                  </div>
                )}
                {canEdit && !m.made_to_order && (
                  <div className="pt-2 flex gap-2">
                    <button
                      type="button"
                      disabled={restockBusyId === m.id}
                      onClick={() => handleRestockProduct(m, 10)}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1"
                    >
                      {restockBusyId === m.id && <Loader2 className="w-3 h-3 animate-spin" />}
                      {t("addStock10")}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "shortages" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              {t("shortagesTab")} — {t("menuRecipes")}
            </h3>
            <div className="space-y-2 text-xs">
              {(shortages?.products ?? []).map((p) => (
                <div key={p.id} className="flex justify-between items-center p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800">
                  <div>
                    <div className="font-bold text-white">{lang === "ar" ? p.name_ar : p.name_en}</div>
                    <div className="text-slate-400">
                      {t("inStockLabel")}: {p.stock_qty} / {t("colMin")}: {p.min_stock_threshold}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={restockBusyId === p.id}
                      onClick={() => handleRestockProduct(p, 12)}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/20 disabled:opacity-50 text-cyan-300 font-bold"
                    >
                      +12
                    </button>
                  )}
                </div>
              ))}
              {(shortages?.products.length ?? 0) === 0 && (
                <div className="text-slate-500">—</div>
              )}
            </div>
          </div>

          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              {t("shortagesTab")} — {t("inventoryStock")}
            </h3>
            <div className="space-y-2 text-xs">
              {(shortages?.raw_materials ?? []).map((rm) => (
                <div key={rm.id} className="flex justify-between items-center p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800">
                  <div>
                    <div className="font-bold text-white">{lang === "ar" ? rm.name_ar : rm.name_en}</div>
                    <div className="text-slate-400">{rm.current_qty} / {rm.min_threshold} {rm.unit}</div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openAdjustModal(rm)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 text-cyan-300 font-bold"
                    >
                      {t("purchaseRestock")}
                    </button>
                  )}
                </div>
              ))}
              {(shortages?.raw_materials.length ?? 0) === 0 && (
                <div className="text-slate-500">—</div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "movements" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 overflow-x-auto">
          <h3 className="font-bold text-white mb-3 flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
            {t("movementsTab")}
          </h3>
          <table className="w-full text-xs text-start">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 text-start">{t("colItem")}</th>
                <th className="py-2 text-start">{t("colType")}</th>
                <th className="py-2 text-start">{t("colDelta")}</th>
                <th className="py-2 text-start">{t("colReason")}</th>
                <th className="py-2 text-start">{t("colTime")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {movements.map((mv) => (
                <tr key={mv.id}>
                  <td className="py-2.5 font-semibold text-white">{mv.item_name}</td>
                  <td className="py-2.5 text-cyan-300 font-mono">{formatMovementType(mv.movement_type)}</td>
                  <td className={`py-2.5 font-mono font-bold ${Number(mv.qty_delta) < 0 ? "text-rose-400" : "text-emerald-400"}`}>
                    {mv.qty_delta}
                  </td>
                  <td className="py-2.5 text-slate-300">{mv.reason || "—"}</td>
                  <td className="py-2.5 text-slate-400">{formatDateTime(mv.created_at, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adjustItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form noValidate onSubmit={handleAdjust} className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-white">{lang === "ar" ? adjustItem.name_ar : adjustItem.name_en}</h3>
              <span className="text-xs font-mono text-slate-400">
                {t("currentQtyLabel")}: {adjustItem.current_qty} {adjustItem.unit}
              </span>
            </div>
            {adjustError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                {adjustError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMoveType("purchase");
                  setQtyInput("10");
                  setAdjustError(null);
                }}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  moveType === "purchase" ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#0b0f19] border-slate-700"
                }`}
              >
                {t("purchaseRestock")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoveType("adjustment");
                  setQtyInput(String(adjustItem.current_qty));
                  setAdjustError(null);
                }}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  moveType === "adjustment" ? "bg-amber-500 text-slate-950 border-amber-400" : "bg-[#0b0f19] border-slate-700"
                }`}
              >
                {t("stockAdjustment")}
              </button>
            </div>
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">
                {moveType === "adjustment" ? t("actualCountLabel") : t("addQtyLabel")} ({adjustItem.unit})
              </label>
              <input
                type="number"
                step="0.01"
                min={moveType === "adjustment" ? "0" : "0.01"}
                value={qtyInput}
                onChange={(e) => {
                  setQtyInput(e.target.value);
                  if (adjustError) setAdjustError(null);
                }}
                className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
              />
              {moveType === "adjustment" && qtyInput.trim() !== "" && Number.isFinite(Number(qtyInput)) && (
                <div className="text-[11px] text-slate-400">
                  {t("differenceLabel")}:{" "}
                  <span className="font-mono font-bold text-cyan-300">
                    {(Number(qtyInput) - Number(adjustItem.current_qty)) >= 0 ? "+" : ""}
                    {(Number(qtyInput) - Number(adjustItem.current_qty)).toFixed(2)} {adjustItem.unit}
                  </span>
                </div>
              )}
            </div>
            <input
              type="text"
              placeholder={t("notes")}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (adjustError) setAdjustError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAdjustItem(null);
                  setAdjustError(null);
                }}
                className="flex-1 py-2 rounded-xl bg-slate-800"
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={adjustBusy}
                className="flex-1 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold inline-flex items-center justify-center gap-1.5"
              >
                {adjustBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("confirm")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
