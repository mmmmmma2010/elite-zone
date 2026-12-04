import { useState } from "react";
import { ArrowRightLeft, Clock, Coffee, Gift, Loader2, Pause, Play, Plus, RefreshCw, UserPlus, X } from "lucide-react";
import { ApiError, apiFetch, generateIdempotencyKey } from "../api/client";
import { getT } from "../i18n/translations";
import type {
  Customer,
  DeviceFloor,
  Lang,
  MenuItem,
  Order,
  RewardRule,
  SessionDetail,
  TenantInfo,
  User,
} from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface SessionDetailModalProps {
  device: DeviceFloor;
  allDevices: DeviceFloor[];
  menuItems: MenuItem[];
  customers: Customer[];
  rewards: RewardRule[];
  user: User;
  tenant: TenantInfo;
  lang: Lang;
  onClose: () => void;
  onUpdated: () => void | Promise<void>;
  onCheckedOut: (receipt: SessionDetail) => void;
}

type PayMethod = "cash" | "wallet" | "card" | "instapay" | "credit";

export function SessionDetailModal({
  device,
  allDevices,
  menuItems,
  customers,
  rewards,
  user,
  tenant,
  lang,
  onClose,
  onUpdated,
  onCheckedOut,
}: SessionDetailModalProps) {
  const t = getT(lang);
  const currency = tenant.currency;
  const session = device.active_session!;
  const availableTargets = allDevices.filter((d) => d.status === "available" && d.id !== device.id);

  const canDiscount = tenant.discount_enabled && (["owner", "admin", "super_admin"].includes(user.role) || user.permissions.includes("apply_discounts"));
  const isManager = ["owner", "admin", "manager", "super_admin"].includes(user.role);

  const [targetDeviceId, setTargetDeviceId] = useState(availableTargets[0]?.id ?? "");
  const [selectedMenuId, setSelectedMenuId] = useState(menuItems[0]?.id ?? "");
  const [orderQty, setOrderQty] = useState(1);
  const [customerId, setCustomerId] = useState(session.customer_id ?? "");
  const [selectedRewardId, setSelectedRewardId] = useState(rewards.filter((r) => r.is_active)[0]?.id ?? "");

  const [discountType, setDiscountType] = useState<"FIXED" | "PERCENTAGE">("FIXED");
  const [discountValue, setDiscountValue] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [applyService, setApplyService] = useState(false);

  const [splitMode, setSplitMode] = useState(false);
  const [singleMethod, setSingleMethod] = useState<PayMethod>("cash");
  const [splitLines, setSplitLines] = useState<Array<{ method: PayMethod; amount: string }>>([
    { method: "cash", amount: "" },
    { method: "instapay", amount: "" },
  ]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const subtotal = Number(session.gaming_total) + Number(session.orders_total);
  const discNum = Number(discountValue || 0);
  const discAmt = discountType === "PERCENTAGE" ? (subtotal * Math.min(100, Math.max(0, discNum))) / 100 : Math.min(subtotal, Math.max(0, discNum));
  const afterDisc = Math.max(0, subtotal - discAmt);
  const svcAmt =
    applyService && tenant.service_enabled
      ? tenant.service_type === "PERCENTAGE"
        ? (afterDisc * Number(tenant.service_value)) / 100
        : Number(tenant.service_value)
      : 0;
  const preRound = afterDisc + svcAmt;
  const estimatedTotal = tenant.round_to_nearest_5 && preRound > 0 ? Math.ceil(preRound / 5) * 5 : preRound;

  const splitSum = splitLines.reduce((s, l) => s + Number(l.amount || 0), 0);
  const splitRemaining = Math.max(0, Number((estimatedTotal - splitSum).toFixed(2)));

  const handleCheckout = async () => {
    const rawDisc = Number(discountValue || 0);
    if (!Number.isFinite(rawDisc) || rawDisc < 0) {
      setError(lang === "ar" ? "قيمة الخصم لا يمكن أن تكون سالبة" : "Discount cannot be negative");
      return;
    }
    if (discountType === "PERCENTAGE" && rawDisc > 100) {
      setError(lang === "ar" ? "نسبة الخصم لا يمكن أن تتجاوز 100%" : "Percentage discount cannot exceed 100%");
      return;
    }
    if (discountType === "FIXED" && rawDisc > subtotal) {
      setError(
        lang === "ar"
          ? `الخصم لا يمكن أن يتجاوز إجمالي الفاتورة (${formatMoney(subtotal, currency, lang)})`
          : `Discount cannot exceed bill subtotal (${formatMoney(subtotal, currency, lang)})`,
      );
      return;
    }
    if (rawDisc > 0 && !discountReason.trim()) {
      setError(lang === "ar" ? "يجب كتابة سبب الخصم" : "Discount reason is required");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        discount_type: discountType,
        discount_value: discountValue || "0.00",
        discount_reason: discountReason || null,
        apply_service: applyService,
        customer_id: customerId || null,
      };
      if (splitMode) {
        body.payments = splitLines
          .filter((l) => Number(l.amount) > 0)
          .map((l) => ({ method: l.method, amount: Number(l.amount).toFixed(2) }));
      } else {
        body.payment_method = singleMethod;
      }

      const receipt = await apiFetch<SessionDetail>(`/api/v1/sessions/${session.id}/checkout`, {
        method: "POST",
        body: JSON.stringify(body),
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
      <div className="w-full max-w-2xl bg-[#131a2a] border border-slate-700 rounded-2xl p-6 shadow-2xl my-8 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-xl font-extrabold text-white">{device.name}</h3>
            <p className="text-xs text-slate-400">
              {formatDateTime(session.started_at, lang)} • {session.billing_mode.toUpperCase()}
              {session.planned_minutes ? ` (${session.planned_minutes} ${t("minutes")})` : ""}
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
              onClick={() =>
                runAction(async () => {
                  const nextMode = session.current_mode === "multi" ? "single" : "multi";
                  await apiFetch(`/api/v1/sessions/${session.id}/switch-mode`, {
                    method: "POST",
                    body: JSON.stringify({ mode: nextMode }),
                  });
                })
              }
              className="px-3 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {session.current_mode === "multi" ? t("switchToSingle") : t("switchToMulti")}
            </button>
          )}

          {device.supports_matches && (
            <button
              disabled={busy || session.status !== "active"}
              onClick={() =>
                runAction(async () => {
                  await apiFetch(`/api/v1/sessions/${session.id}/add-match`, {
                    method: "POST",
                    body: JSON.stringify({ count: 1 }),
                  });
                })
              }
              className="px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-bold disabled:opacity-40"
            >
              {t("addMatch")}
            </button>
          )}

          {[15, 30, 60].map((mins) => (
            <button
              key={mins}
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await apiFetch(`/api/v1/sessions/${session.id}/extend`, {
                    method: "POST",
                    body: JSON.stringify({ extra_minutes: mins }),
                  });
                })
              }
              className="px-2.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1"
            >
              <Clock className="w-3 h-3" />+{mins}m
            </button>
          ))}

          {isManager && (
            <button
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const ep = session.status === "paused" ? "resume" : "pause";
                  await apiFetch(`/api/v1/sessions/${session.id}/${ep}`, { method: "POST", body: JSON.stringify({}) });
                })
              }
              className="px-3 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-100 text-xs font-bold flex items-center gap-1.5"
            >
              {session.status === "paused" ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {session.status === "paused" ? t("resumeSession") : t("pauseSession")}
            </button>
          )}
        </div>

        {/* Attach Customer & Transfer & Rewards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#0b0f1a] border border-slate-800">
            <UserPlus className="w-4 h-4 text-cyan-400 shrink-0" />
            <select
              value={customerId}
              onChange={(e) => {
                const cid = e.target.value;
                setCustomerId(cid);
                runAction(async () => {
                  await apiFetch(`/api/v1/sessions/${session.id}/customer`, {
                    method: "PATCH",
                    body: JSON.stringify({ customer_id: cid || null }),
                  });
                });
              }}
              className="flex-1 bg-transparent text-xs text-slate-200 focus:outline-none"
            >
              <option value="" className="bg-[#0b0f1a]">{t("optionalCustomer")}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id} className="bg-[#0b0f1a]">
                  {c.name} ({formatMoney(c.balance, currency, lang)})
                </option>
              ))}
            </select>
          </div>

          {availableTargets.length > 0 && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#0b0f1a] border border-slate-800">
              <ArrowRightLeft className="w-4 h-4 text-amber-400 shrink-0" />
              <select
                value={targetDeviceId}
                onChange={(e) => setTargetDeviceId(e.target.value)}
                className="flex-1 bg-transparent text-xs text-slate-200 focus:outline-none"
              >
                {availableTargets.map((d) => (
                  <option key={d.id} value={d.id} className="bg-[#0b0f1a]">
                    {d.name} ({d.device_type})
                  </option>
                ))}
              </select>
              <button
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    await apiFetch(`/api/v1/sessions/${session.id}/transfer`, {
                      method: "POST",
                      body: JSON.stringify({ target_device_id: targetDeviceId }),
                    });
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold"
              >
                {t("transferDevice")}
              </button>
            </div>
          )}
        </div>

        {rewards.filter((r) => r.is_active).length > 0 && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#0b0f1a] border border-slate-800">
            <Gift className="w-4 h-4 text-emerald-400 shrink-0" />
            <select
              value={selectedRewardId}
              onChange={(e) => setSelectedRewardId(e.target.value)}
              className="flex-1 bg-transparent text-xs text-slate-200 focus:outline-none"
            >
              {rewards.filter((r) => r.is_active).map((r) => (
                <option key={r.id} value={r.id} className="bg-[#0b0f1a]">
                  {r.name} (≥ {r.threshold_minutes}m)
                </option>
              ))}
            </select>
            <button
              disabled={busy || !selectedRewardId}
              onClick={() =>
                runAction(async () => {
                  await apiFetch(`/api/v1/sessions/${session.id}/redeem-reward`, {
                    method: "POST",
                    body: JSON.stringify({ reward_rule_id: selectedRewardId }),
                  });
                })
              }
              className="px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold"
            >
              {t("redeemReward")}
            </button>
          </div>
        )}

        {/* Segments & Quick Café */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl bg-[#0b0f1a] border border-slate-800 space-y-2">
            <div className="text-xs font-bold text-slate-300">{t("gamingTotal")}</div>
            <div className="space-y-1.5 max-h-28 overflow-y-auto text-xs">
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

          <div className="p-3.5 rounded-xl bg-[#0b0f1a] border border-slate-800 space-y-2">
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
                onClick={() => {
                  if (!selectedMenuId) return;
                  const idemKey = generateIdempotencyKey();
                  runAction(async () => {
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
                }}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1 max-h-20 overflow-y-auto text-xs">
              {session.orders
                .filter((o) => o.status === "confirmed")
                .flatMap((o) => o.items.map((item) => ({ ...item, isQr: o.source === "qr", note: o.customer_note })))
                .map((item) => (
                  <div key={item.id} className="flex justify-between items-center text-slate-300 gap-2">
                    <span className="truncate">
                      {item.isQr && <span className="me-1 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px] font-bold">QR</span>}
                      {item.qty}× {item.item_name_snapshot}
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

        {/* Settlement: Discount + Service + Split Payments */}
        <div className="p-4 rounded-xl bg-[#0b0f1a] border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-300">{t("paymentMethod")}</span>
            <button
              type="button"
              onClick={() => setSplitMode((s) => !s)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                splitMode ? "bg-indigo-500/20 border-indigo-400 text-indigo-200" : "bg-slate-800 border-slate-700 text-slate-300"
              }`}
            >
              {t("splitPayment")}
            </button>
          </div>

          {!splitMode ? (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
              {(["cash", "card", "wallet", "instapay", "credit"] as const).map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setSingleMethod(pm)}
                  className={`py-2 rounded-xl text-xs font-bold border transition ${
                    singleMethod === pm
                      ? "bg-cyan-500 text-slate-950 border-cyan-400"
                      : "bg-[#131a2a] border-slate-700 text-slate-300"
                  }`}
                >
                  {t(pm)}
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {splitLines.map((line, idx) => (
                <div key={idx} className="flex gap-2">
                  <select
                    value={line.method}
                    onChange={(e) => {
                      const next = [...splitLines];
                      next[idx].method = e.target.value as PayMethod;
                      setSplitLines(next);
                    }}
                    className="bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-1.5 text-xs"
                  >
                    {(["cash", "card", "wallet", "instapay", "credit"] as const).map((pm) => (
                      <option key={pm} value={pm}>{t(pm)}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder={t("amount")}
                    value={line.amount}
                    onChange={(e) => {
                      const next = [...splitLines];
                      next[idx].amount = e.target.value;
                      setSplitLines(next);
                    }}
                    className="flex-1 bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>
              ))}
              <div className="flex justify-between text-xs text-slate-400">
                <span>{t("paidNow")}: <strong className="text-emerald-300">{formatMoney(splitSum, currency, lang)}</strong></span>
                <span>{t("remaining")}: <strong className="text-amber-300">{formatMoney(splitRemaining, currency, lang)}</strong></span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3 items-center">
            {canDiscount && (
              <div className="flex-1 space-y-1">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as "FIXED" | "PERCENTAGE")}
                    className="bg-[#131a2a] border border-slate-700 rounded-xl px-2 py-1.5 text-xs"
                  >
                    <option value="FIXED">{t("discount")} ({currency})</option>
                    <option value="PERCENTAGE">{t("discount")} (%)</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max={discountType === "PERCENTAGE" ? 100 : Number(subtotal.toFixed(2))}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="w-24 bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder={t("discountReason")}
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                    className="flex-1 min-w-[140px] bg-[#131a2a] border border-slate-700 rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>
                {(discNum < 0 || (discountType === "PERCENTAGE" ? discNum > 100 : discNum > subtotal)) && (
                  <div className="text-[11px] text-rose-400">
                    {discNum < 0
                      ? lang === "ar"
                        ? "قيمة الخصم لا يمكن أن تكون سالبة"
                        : "Discount cannot be negative"
                      : discountType === "PERCENTAGE"
                        ? lang === "ar"
                          ? "الحد الأقصى للخصم 100%"
                          : "Max discount is 100%"
                        : lang === "ar"
                          ? `الحد الأقصى للخصم ${formatMoney(subtotal, currency, lang)}`
                          : `Max discount is ${formatMoney(subtotal, currency, lang)}`}
                  </div>
                )}
              </div>
            )}

            {tenant.service_enabled && (
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyService}
                  onChange={(e) => setApplyService(e.target.checked)}
                />
                {t("serviceCharge")} ({tenant.service_value}{tenant.service_type === "PERCENTAGE" ? "%" : ` ${currency}`})
              </label>
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800">
            <div>
              <div className="text-xs text-slate-400">
                {t("grandTotal")} {tenant.round_to_nearest_5 ? `(${t("roundingLabel")})` : ""}
              </div>
              <div className="text-2xl font-extrabold text-cyan-300">
                {formatMoney(estimatedTotal, currency, lang)}
              </div>
            </div>
            <button
              disabled={busy}
              onClick={handleCheckout}
              className="px-6 py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm transition inline-flex items-center gap-2"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {t("checkout")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
