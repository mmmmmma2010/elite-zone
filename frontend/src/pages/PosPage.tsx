import { useEffect, useState } from "react";
import { Coffee, Loader2, Minus, Plus, Search, ShoppingCart, Trash2, XCircle } from "lucide-react";
import { ApiError, apiFetch, generateIdempotencyKey } from "../api/client";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { getT } from "../i18n/translations";
import type { Lang, MenuCategory, MenuItem, Order, UserRole } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface PosPageProps {
  categories: MenuCategory[];
  menuItems: MenuItem[];
  userRole: UserRole;
  currency: string;
  lang: Lang;
  onOrderCompleted: () => void;
}

export function PosPage({ categories, menuItems, userRole, currency, lang, onOrderCompleted }: PosPageProps) {
  const t = getT(lang);
  const [selectedCat, setSelectedCat] = useState<string>("ALL");
  const [stockFilter, setStockFilter] = useState<"ALL" | "IN_STOCK" | "LOW" | "OUT_OF_STOCK">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartBumpKey, setCartBumpKey] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "wallet" | "card" | "instapay">("cash");
  const [orders, setOrders] = useState<Order[]>([]);
  const [voidTarget, setVoidTarget] = useState<Order | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = async () => {
    try {
      const data = await apiFetch<Order[]>("/api/v1/orders?limit=25");
      setOrders(data);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const addToCart = (id: string) => {
    setCart((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
    setCartBumpKey((k) => k + 1);
  };

  const changeQty = (id: string, delta: number) => {
    setCart((prev) => {
      const next = (prev[id] ?? 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
    setCartBumpKey((k) => k + 1);
  };

  const cartEntries = Object.entries(cart)
    .map(([id, qty]) => ({ item: menuItems.find((m) => m.id === id)!, qty }))
    .filter((e) => Boolean(e.item));

  const cartTotal = cartEntries.reduce((sum, e) => sum + Number(e.item.price) * e.qty, 0);

  const handleSubmitOrder = async () => {
    if (cartEntries.length === 0) return;
    setBusy(true);
    setError(null);
    const key = generateIdempotencyKey();
    try {
      await apiFetch<Order>("/api/v1/orders", {
        method: "POST",
        headers: { "Idempotency-Key": key },
        body: JSON.stringify({
          order_type: "takeaway",
          payment_method: paymentMethod,
          items: cartEntries.map((e) => ({ menu_item_id: e.item.id, qty: e.qty })),
        }),
      });
      setCart({});
      await loadOrders();
      onOrderCompleted();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Order failed");
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async () => {
    if (!voidTarget) return;
    if (voidReason.trim().length < 2) {
      setVoidError(
        lang === "ar"
          ? "يرجى كتابة سبب الإلغاء (حرفين على الأقل)"
          : "Please enter a void reason (at least 2 characters)",
      );
      return;
    }
    setBusy(true);
    setVoidError(null);
    setError(null);
    try {
      await apiFetch(`/api/v1/orders/${voidTarget.id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      setVoidTarget(null);
      setVoidReason("");
      await loadOrders();
      onOrderCompleted();
    } catch (err) {
      setVoidError(err instanceof ApiError ? err.localized(lang) : "Void failed");
    } finally {
      setBusy(false);
    }
  };

  const visibleItems = menuItems.filter((m) => {
    if (!m.is_active) return false;
    if (selectedCat !== "ALL" && m.category_id !== selectedCat) return false;
    if (stockFilter !== "ALL") {
      const effectiveStatus = m.made_to_order ? "IN_STOCK" : m.stock_status;
      if (effectiveStatus !== stockFilter) return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (q && !m.name_ar.toLowerCase().includes(q) && !m.name_en.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Menu Catalog */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
              <Coffee className="w-5 h-5 text-amber-400" />
              {t("takeawayPos")}
              <span className="px-2 py-0.5 rounded-lg bg-slate-800 text-xs text-slate-300 font-bold">
                {visibleItems.length}
              </span>
            </h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === "ar" ? "ابحث عن صنف..." : "Quick find items..."}
                className="ps-8 pe-3 py-1.5 bg-[#131a2a] border border-slate-700 rounded-xl text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["ALL", t("all")],
                  ["IN_STOCK", lang === "ar" ? "متوفر" : "In stock"],
                  ["LOW", t("lowStockAlert")],
                  ["OUT_OF_STOCK", lang === "ar" ? "نفذت الكمية" : "Out of stock"],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  onClick={() => setStockFilter(st)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border ${
                    stockFilter === st ? "bg-emerald-500 text-slate-950 border-emerald-400" : "bg-[#131a2a] border-slate-800 text-slate-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setSelectedCat("ALL")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  selectedCat === "ALL" ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#131a2a] border-slate-800 text-slate-300"
                }`}
              >
                {t("all")}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCat(cat.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                    selectedCat === cat.id ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#131a2a] border-slate-800 text-slate-300"
                  }`}
                >
                  {lang === "ar" ? cat.name_ar : cat.name_en}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 stagger-grid">
            {visibleItems.map((item) => {
              const outOfStock = !item.made_to_order && item.stock_status === "OUT_OF_STOCK";
              const inCartQty = cart[item.id] ?? 0;
              return (
                <button
                  key={item.id}
                  disabled={outOfStock}
                  onClick={() => addToCart(item.id)}
                  className="card-interactive relative p-4 rounded-2xl bg-[#131a2a] hover:bg-[#1a2338] disabled:opacity-50 border border-slate-800 hover:border-cyan-500/50 text-start transition flex flex-col justify-between"
                >
                  <div className="flex items-start justify-between gap-1">
                    <div className="font-bold text-white text-sm">{lang === "ar" ? item.name_ar : item.name_en}</div>
                    <div className="flex items-center gap-1">
                      {inCartQty > 0 && (
                        <span
                          key={`${item.id}-${inCartQty}`}
                          className="animate-cart-bump px-1.5 py-0.5 rounded-full bg-cyan-500 text-slate-950 text-[10px] font-extrabold"
                        >
                          {inCartQty}
                        </span>
                      )}
                      {!item.made_to_order && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            item.stock_status === "OUT_OF_STOCK"
                              ? "bg-rose-500/20 text-rose-300"
                              : item.stock_status === "LOW"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {item.stock_qty}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-cyan-300 font-extrabold text-base mt-2">
                    {formatMoney(item.price, currency, lang)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Cart */}
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-cyan-400" />
                {t("cart")}
                {cartEntries.length > 0 && (
                  <span
                    key={cartBumpKey}
                    className="animate-cart-bump px-2 py-0.5 rounded-full bg-cyan-500 text-slate-950 text-[11px] font-extrabold"
                  >
                    {cartEntries.reduce((sum, e) => sum + e.qty, 0)}
                  </span>
                )}
              </h3>
              {cartEntries.length > 0 && (
                <button onClick={() => setCart({})} className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs animate-shake">
                {error}
              </div>
            )}

            {cartEntries.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">{t("emptyCart")}</div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {cartEntries.map(({ item, qty }) => (
                  <div key={item.id} className="animate-row-in flex items-center justify-between p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800">
                    <div>
                      <div className="text-xs font-bold text-white">{lang === "ar" ? item.name_ar : item.name_en}</div>
                      <div className="text-[11px] text-slate-400">{formatMoney(Number(item.price) * qty, currency, lang)}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => changeQty(item.id, -1)} className="p-1 rounded bg-slate-800 hover:bg-slate-700">
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-bold w-5 text-center tabular-nums">{qty}</span>
                      <button onClick={() => changeQty(item.id, 1)} className="p-1 rounded bg-slate-800 hover:bg-slate-700">
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-800">
            <div className="grid grid-cols-4 gap-1.5">
              {(["cash", "wallet", "card", "instapay"] as const).map((pm) => (
                <button
                  key={pm}
                  onClick={() => setPaymentMethod(pm)}
                  className={`py-2 rounded-xl text-xs font-bold border ${
                    paymentMethod === pm ? "bg-cyan-500 text-slate-950 border-cyan-400" : "bg-[#0b0f19] border-slate-700 text-slate-300"
                  }`}
                >
                  {t(pm)}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-base font-extrabold">
              <span>{t("grandTotal")}:</span>
              <span className="text-cyan-300">
                <AnimatedNumber value={cartTotal} format={(n) => formatMoney(n.toFixed(2), currency, lang)} durationMs={260} />
              </span>
            </div>
            <button
              disabled={busy || cartEntries.length === 0}
              onClick={handleSubmitOrder}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-extrabold inline-flex items-center justify-center gap-2"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {t("sendOrder")}
            </button>
          </div>
        </div>
      </div>

      {/* Recent Orders + Manager Void */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5">
        <h3 className="font-bold text-white mb-3">{t("recentOrders")}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 text-start">{t("colId")}</th>
                <th className="py-2 text-start">{t("colType")}</th>
                <th className="py-2 text-start">{t("colItems")}</th>
                <th className="py-2 text-start">{t("grandTotal")}</th>
                <th className="py-2 text-start">{t("colStatus")}</th>
                <th className="py-2 text-start">{t("colTime")}</th>
                {(userRole === "owner" || userRole === "manager") && <th className="py-2 text-end">{t("colAction")}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {orders.map((ord) => (
                <tr key={ord.id}>
                  <td className="py-2.5 font-mono text-slate-400">{ord.id.slice(0, 8)}</td>
                  <td className="py-2.5">
                    {ord.order_type === "takeaway" ? t("orderTakeaway") : t("orderSession")}
                    {ord.source === "qr" && (
                      <span className="ms-1.5 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px] font-bold">
                        QR
                      </span>
                    )}
                  </td>
                  <td className="py-2.5">
                    {ord.items.map((i) => `${i.qty}× ${i.item_name_snapshot}`).join(", ")}
                    {ord.customer_note ? <div className="text-[11px] text-amber-300">"{ord.customer_note}"</div> : null}
                  </td>
                  <td className="py-2.5 font-bold text-cyan-300">{formatMoney(ord.total_amount, currency, lang)}</td>
                  <td className="py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        ord.status === "voided" || ord.status === "rejected"
                          ? "bg-rose-500/20 text-rose-300"
                          : ord.status === "pending"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      {ord.status === "voided"
                        ? t("voided")
                        : ord.status === "rejected"
                          ? t("rejected")
                          : ord.status === "pending"
                            ? t("pending")
                            : t("confirmed")}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-400">{formatDateTime(ord.created_at, lang)}</td>
                  {(userRole === "owner" || userRole === "manager") && (
                    <td className="py-2.5 text-end">
                      {ord.status === "confirmed" && !ord.session_id && (
                        <button
                          onClick={() => {
                            setVoidTarget(ord);
                            setVoidReason("");
                            setVoidError(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 font-semibold inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {t("voidOrder")}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131a2a] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-white">{t("voidOrder")}</h3>
            {voidError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                {voidError}
              </div>
            )}
            <input
              type="text"
              placeholder={t("voidReason")}
              value={voidReason}
              onChange={(e) => {
                setVoidReason(e.target.value);
                if (voidError) setVoidError(null);
              }}
              className="w-full bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2.5 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setVoidTarget(null);
                  setVoidError(null);
                }}
                className="flex-1 py-2 rounded-xl bg-slate-800 text-slate-200"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleVoid}
                className="flex-1 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white font-bold inline-flex items-center justify-center gap-1.5"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t("confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
