import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Coffee, Gamepad2, Minus, Plus, Receipt, RefreshCw, ShoppingBag } from "lucide-react";
import { ApiError, apiFetch, generateIdempotencyKey } from "../api/client";
import { getT } from "../i18n/translations";
import type { Lang, Order, PublicQrContext } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface GuestQrOrderPageProps {
  qrToken: string;
  lang: Lang;
  onToggleLang: () => void;
}

export function GuestQrOrderPage({ qrToken, lang, onToggleLang }: GuestQrOrderPageProps) {
  const t = getT(lang);
  const [ctx, setCtx] = useState<PublicQrContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCat, setSelectedCat] = useState<string>("ALL");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<"menu" | "receipt">("menu");

  const loadContext = useCallback(async () => {
    setError(null);
    try {
      const data = await apiFetch<PublicQrContext>(`/api/v1/public/qr/${encodeURIComponent(qrToken)}`);
      setCtx(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Invalid QR code");
    } finally {
      setLoading(false);
    }
  }, [qrToken, lang]);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const changeQty = (itemId: string, delta: number) => {
    setSuccessMsg(null);
    setCart((prev) => {
      const next = (prev[itemId] ?? 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: Math.min(20, next) };
    });
  };

  const cartEntries = ctx
    ? Object.entries(cart)
        .map(([id, qty]) => ({ item: ctx.items.find((i) => i.id === id)!, qty }))
        .filter((e) => Boolean(e.item))
    : [];

  const cartTotal = cartEntries.reduce((sum, e) => sum + Number(e.item.price) * e.qty, 0);
  const cartCount = cartEntries.reduce((sum, e) => sum + e.qty, 0);

  const handleSubmitOrder = async () => {
    if (!ctx || cartEntries.length === 0) return;
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    const idemKey = generateIdempotencyKey();
    try {
      await apiFetch<Order>(`/api/v1/public/qr/${encodeURIComponent(qrToken)}/orders`, {
        method: "POST",
        headers: { "Idempotency-Key": idemKey },
        body: JSON.stringify({
          items: cartEntries.map((e) => ({ menu_item_id: e.item.id, qty: e.qty })),
          customer_note: note.trim() || null,
        }),
      });
      setCart({});
      setNote("");
      setSuccessMsg(t("orderSentSuccess"));
      await loadContext();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed to send order");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0b0f19] flex items-center justify-center text-cyan-400 font-bold">
        PS-Cafe-Pro...
      </div>
    );
  }

  if (!ctx) {
    return (
      <div className="min-h-screen bg-[#0b0f19] flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-[#131a2a] border border-rose-500/40 rounded-2xl p-6 text-center space-y-3">
          <div className="text-rose-400 font-bold">{error || "Invalid QR Code"}</div>
          <button
            onClick={loadContext}
            className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold"
          >
            {t("refresh")}
          </button>
        </div>
      </div>
    );
  }

  const visibleItems = ctx.items.filter((i) => selectedCat === "ALL" || i.category_id === selectedCat);

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 pb-28">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-[#111726]/95 backdrop-blur border-b border-slate-800 px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-slate-400">{ctx.cafe_name}</div>
              <div className="font-extrabold text-white flex items-center gap-2">
                <span>{ctx.device_name}</span>
                <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px]">
                  {ctx.device_type}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadContext}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
              title={t("refresh")}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={onToggleLang}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700"
            >
              {lang === "ar" ? "EN" : "عربي"}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        {!ctx.has_active_session ? (
          <div className="p-6 rounded-2xl bg-[#131a2a] border border-amber-500/40 text-center space-y-3 mt-6">
            <Coffee className="w-10 h-10 text-amber-400 mx-auto" />
            <h2 className="text-lg font-extrabold text-white">{t("noActiveSessionQr")}</h2>
            <p className="text-sm text-slate-400">{t("askCashierToStart")}</p>
            <button
              onClick={loadContext}
              className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm"
            >
              {t("refresh")}
            </button>
          </div>
        ) : (
          <>
            {/* Live Receipt Summary Strip & Tabs */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setActiveView("menu")}
                className={`py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  activeView === "menu"
                    ? "bg-cyan-500 text-slate-950 border-cyan-400"
                    : "bg-[#131a2a] border-slate-800 text-slate-300"
                }`}
              >
                <Coffee className="w-4 h-4" />
                {t("qrOrderTitle")}
              </button>
              <button
                onClick={() => setActiveView("receipt")}
                className={`py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  activeView === "receipt"
                    ? "bg-cyan-500 text-slate-950 border-cyan-400"
                    : "bg-[#131a2a] border-slate-800 text-slate-300"
                }`}
              >
                <Receipt className="w-4 h-4" />
                {t("yourSessionReceipt")} ({formatMoney(ctx.grand_total, ctx.currency, lang)})
              </button>
            </div>

            {successMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-sm">
                {error}
              </div>
            )}

            {activeView === "menu" ? (
              <div className="space-y-4">
                {/* Category Filter */}
                <div className="flex gap-2 overflow-x-auto pb-1">
                  <button
                    onClick={() => setSelectedCat("ALL")}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap ${
                      selectedCat === "ALL"
                        ? "bg-indigo-500 text-white border-indigo-400"
                        : "bg-[#131a2a] border-slate-800 text-slate-300"
                    }`}
                  >
                    {t("all")}
                  </button>
                  {ctx.categories.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setSelectedCat(c.id)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap ${
                        selectedCat === c.id
                          ? "bg-indigo-500 text-white border-indigo-400"
                          : "bg-[#131a2a] border-slate-800 text-slate-300"
                      }`}
                    >
                      {lang === "ar" ? c.name_ar : c.name_en}
                    </button>
                  ))}
                </div>

                {/* Menu Cards */}
                <div className="space-y-2.5">
                  {visibleItems.map((item) => {
                    const qty = cart[item.id] ?? 0;
                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl bg-[#131a2a] border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold text-white text-sm">
                            {lang === "ar" ? item.name_ar : item.name_en}
                          </div>
                          <div className="text-cyan-300 font-extrabold text-sm mt-0.5">
                            {formatMoney(item.price, ctx.currency, lang)}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {qty > 0 ? (
                            <>
                              <button
                                onClick={() => changeQty(item.id, -1)}
                                className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <span className="w-6 text-center font-extrabold text-white">{qty}</span>
                              <button
                                onClick={() => changeQty(item.id, 1)}
                                className="w-8 h-8 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <button
                              onClick={() => changeQty(item.id, 1)}
                              className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              {t("sendOrder").split(" ")[0]}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {cartCount > 0 && (
                  <input
                    type="text"
                    maxLength={250}
                    placeholder={t("addNotePlaceholder")}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full bg-[#131a2a] border border-slate-700 rounded-xl px-4 py-3 text-sm text-white placeholder:text-slate-500"
                  />
                )}
              </div>
            ) : (
              /* Live Session Receipt Tab */
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">{t("gamingTotal")}:</span>
                    <span className="font-bold">{formatMoney(ctx.gaming_total, ctx.currency, lang)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">{t("ordersTotal")}:</span>
                    <span className="font-bold text-amber-300">{formatMoney(ctx.orders_total, ctx.currency, lang)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-800 text-base font-extrabold text-cyan-300">
                    <span>{t("grandTotal")}:</span>
                    <span>{formatMoney(ctx.grand_total, ctx.currency, lang)}</span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {ctx.session_orders.map((ord) => (
                    <div key={ord.id} className="p-3.5 rounded-2xl bg-[#131a2a] border border-slate-800 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">{formatDateTime(ord.created_at, lang)}</span>
                        <div className="flex items-center gap-1.5">
                          {ord.source === "qr" && (
                            <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold text-[10px]">
                              {t("qrBadge")}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded font-bold text-[10px] ${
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
                        </div>
                      </div>
                      {ord.items.map((item) => (
                        <div key={item.id} className="flex justify-between text-slate-200">
                          <span>
                            {item.qty}× {item.item_name_snapshot}
                          </span>
                          <span>{formatMoney(item.line_total, ctx.currency, lang)}</span>
                        </div>
                      ))}
                      {ord.customer_note && (
                        <div className="text-[11px] text-amber-300 pt-1">"{ord.customer_note}"</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Sticky Bottom Cart Bar */}
      {ctx.has_active_session && activeView === "menu" && cartCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-[#111726]/95 backdrop-blur border-t border-slate-800 p-4">
          <div className="max-w-xl mx-auto flex items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-400 flex items-center gap-1">
                <ShoppingBag className="w-3.5 h-3.5 text-cyan-400" />
                {cartCount}
              </div>
              <div className="text-lg font-extrabold text-cyan-300">
                {formatMoney(cartTotal, ctx.currency, lang)}
              </div>
            </div>
            <button
              disabled={submitting}
              onClick={handleSubmitOrder}
              className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm"
            >
              {submitting ? "..." : t("sendOrder")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
