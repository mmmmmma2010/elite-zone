import { useState } from "react";
import { ArrowRightLeft, Coffee, Pause, Play, Plus, RefreshCw, X } from "lucide-react";
import { ApiError, apiFetch, generateIdempotencyKey } from "../api/client";
import { getT } from "../i18n/translations";
import type { Customer, DeviceFloor, Lang, MenuItem, Order, SessionDetail, UserRole } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface SessionDetailModalProps {
  device: DeviceFloor;
  allDevices: DeviceFloor[];
  menuItems: MenuItem[];
  customers: Customer[];
  userRole: UserRole;
  currency: string;
  lang: Lang;
  onClose: () => void;
  onUpdated: () => void;
  onCheckedOut: (receipt: SessionDetail) => void;
}

export function SessionDetailModal({
  device,
  allDevices,
  menuItems,
  customers,
  userRole,
  currency,
  lang,
  onClose,
  onUpdated,
  onCheckedOut,
}: SessionDetailModalProps) {
  const t = getT(lang);
  const session = device.active_session!;
  const availableTargets = allDevices.filter((d) => d.status === "available" && d.id !== device.id);

  const [targetDeviceId, setTargetDeviceId] = useState(availableTargets[0]?.id ?? "");
  const [selectedMenuId, setSelectedMenuId] = useState(menuItems[0]?.id ?? "");
  const [orderQty, setOrderQty] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "wallet" | "card" | "credit">("cash");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [customerId, setCustomerId] = useState(session.customer_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchMode = () => {
    const nextMode = session.current_mode === "multi" ? "single" : "multi";
    return runAction(async () => {
      await apiFetch(`/api/v1/sessions/${session.id}/switch-mode`, {
        method: "POST",
        body: JSON.stringify({ mode: nextMode }),
      });
    });
  };

  const handleAddMatch = () =>
    runAction(async () => {
      await apiFetch(`/api/v1/sessions/${session.id}/add-match`, {
        method: "POST",
        body: JSON.stringify({ count: 1 }),
      });
    });

  const handlePauseResume = () =>
    runAction(async () => {
      const endpoint = session.status === "paused" ? "resume" : "pause";
      await apiFetch(`/api/v1/sessions/${session.id}/${endpoint}`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    });

  const handleTransfer = () => {
    if (!targetDeviceId) return;
    return runAction(async () => {
      await apiFetch(`/api/v1/sessions/${session.id}/transfer`, {
        method: "POST",
        body: JSON.stringify({ target_device_id: targetDeviceId }),
      });
    });
  };

  const handleAddOrder = () => {
    if (!selectedMenuId) return;
    const idemKey = generateIdempotencyKey();
    return runAction(async () => {
      await apiFetch<Order>("/api/v1/orders", {
        method: "POST",
        headers: { "Idempotency-Key": idemKey },
        body: JSON.stringify({
          order_type: "session",
          session_id: session.id,
          items: [{ menu_item_id: selectedMenuId, qty: orderQty }],
        }),
      });
    });
  };

  const handleCheckout = async () => {
    setBusy(true);
    setError(null);
    try {
      const receipt = await apiFetch<SessionDetail>(`/api/v1/sessions/${session.id}/checkout`, {
        method: "POST",
        body: JSON.stringify({
          payment_method: paymentMethod,
          discount_amount: discountAmount || "0.00",
          discount_reason: discountReason || null,
          customer_id: customerId || null,
        }),
      });
      onCheckedOut(receipt);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Checkout failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[#131a2a] border border-slate-700 rounded-2xl p-6 shadow-2xl my-8 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-xl font-extrabold text-white">{device.name}</h3>
            <p className="text-xs text-slate-400">
              {formatDateTime(session.started_at, lang)} • {session.billing_mode.toUpperCase()}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">
            {error}
          </div>
        )}

        {/* Quick Controls */}
        <div className="flex flex-wrap gap-2">
          {session.billing_mode !== "match" && (
            <button
              disabled={busy || session.status !== "active"}
              onClick={handleSwitchMode}
              className="px-3.5 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {session.current_mode === "multi" ? t("switchToSingle") : t("switchToMulti")}
            </button>
          )}

          <button
            disabled={busy || session.status !== "active"}
            onClick={handleAddMatch}
            className="px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-bold disabled:opacity-40"
          >
            {t("addMatch")}
          </button>

          {(userRole === "owner" || userRole === "manager") && (
            <button
              disabled={busy}
              onClick={handlePauseResume}
              className="px-3.5 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-100 text-xs font-bold flex items-center gap-1.5"
            >
              {session.status === "paused" ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {session.status === "paused" ? t("resumeSession") : t("pauseSession")}
            </button>
          )}
        </div>

        {/* Device Transfer */}
        {availableTargets.length > 0 && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-[#0b0f19] border border-slate-800">
            <ArrowRightLeft className="w-4 h-4 text-amber-400 shrink-0" />
            <select
              value={targetDeviceId}
              onChange={(e) => setTargetDeviceId(e.target.value)}
              className="flex-1 bg-transparent text-sm text-slate-200 focus:outline-none"
            >
              {availableTargets.map((d) => (
                <option key={d.id} value={d.id} className="bg-[#0b0f19]">
                  {d.name} ({d.device_type})
                </option>
              ))}
            </select>
            <button
              disabled={busy}
              onClick={handleTransfer}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
            >
              {t("transferDevice")}
            </button>
          </div>
        )}

        {/* Segments Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-2">
            <div className="text-xs font-bold text-slate-300">{t("gamingTotal")}</div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
              {session.segments.map((seg) => (
                <div key={seg.id} className="flex justify-between text-slate-300">
                  <span>
                    {seg.device_name || device.name} • {seg.mode}
                    {seg.mode === "match" ? ` ×${seg.match_count}` : ""}
                  </span>
                  <span className="font-semibold text-white">{formatMoney(seg.subtotal, currency, lang)}</span>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-800 flex justify-between text-sm font-bold text-cyan-300">
              <span>{t("gamingTotal")}</span>
              <span>{formatMoney(session.gaming_total, currency, lang)}</span>
            </div>
          </div>

          {/* Quick Café Order */}
          <div className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-2.5">
            <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
              <Coffee className="w-3.5 h-3.5 text-amber-400" />
              {t("quickOrder")}
            </div>
            <div className="flex gap-2">
              <select
                value={selectedMenuId}
                onChange={(e) => setSelectedMenuId(e.target.value)}
                className="flex-1 bg-[#131a2a] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
              >
                {menuItems.filter((m) => m.is_active).map((m) => (
                  <option key={m.id} value={m.id}>
                    {lang === "ar" ? m.name_ar : m.name_en} ({formatMoney(m.price, currency, lang)})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={50}
                value={orderQty}
                onChange={(e) => setOrderQty(Number(e.target.value) || 1)}
                className="w-14 bg-[#131a2a] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-center"
              />
              <button
                disabled={busy}
                onClick={handleAddOrder}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1 max-h-24 overflow-y-auto text-xs">
              {session.orders
                .filter((o) => o.status === "confirmed")
                .flatMap((o) =>
                  o.items.map((item) => ({
                    ...item,
                    isQr: o.source === "qr",
                    note: o.customer_note,
                  }))
                )
                .map((item) => (
                  <div key={item.id} className="flex justify-between items-center text-slate-300 gap-2">
                    <span className="truncate">
                      {item.isQr && (
                        <span className="me-1.5 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px] font-bold">
                          QR
                        </span>
                      )}
                      {item.qty}× {item.item_name_snapshot}
                      {item.note ? <span className="text-amber-300 ms-1">({item.note})</span> : null}
                    </span>
                    <span className="shrink-0">{formatMoney(item.line_total, currency, lang)}</span>
                  </div>
                ))}
            </div>
            <div className="pt-2 border-t border-slate-800 flex justify-between text-sm font-bold text-amber-300">
              <span>{t("ordersTotal")}</span>
              <span>{formatMoney(session.orders_total, currency, lang)}</span>
            </div>
          </div>
        </div>

        {/* Settlement & Checkout */}
        <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(["cash", "wallet", "card", "credit"] as const).map((pm) => (
              <button
                key={pm}
                type="button"
                onClick={() => setPaymentMethod(pm)}
                className={`py-2 rounded-xl text-xs font-bold border transition ${
                  paymentMethod === pm
                    ? "bg-cyan-500 text-slate-950 border-cyan-400"
                    : "bg-[#131a2a] border-slate-700 text-slate-300"
                }`}
              >
                {t(pm)}
              </button>
            ))}
          </div>

          {paymentMethod === "credit" && (
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100"
            >
              <option value="">{t("selectCustomer")}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatMoney(c.balance, currency, lang)})
                </option>
              ))}
            </select>
          )}

          {(userRole === "owner" || userRole === "manager") && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder={t("discount")}
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                className="bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder={t("discountReason")}
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                className="bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-2 text-sm"
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <div>
              <div className="text-xs text-slate-400">{t("grandTotal")}</div>
              <div className="text-2xl font-extrabold text-cyan-300">
                {formatMoney(
                  Math.max(0, Number(session.gaming_total) + Number(session.orders_total) - Number(discountAmount || 0)),
                  currency,
                  lang
                )}
              </div>
            </div>
            <button
              disabled={busy}
              onClick={handleCheckout}
              className="px-6 py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-sm transition"
            >
              {busy ? "..." : t("checkout")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
