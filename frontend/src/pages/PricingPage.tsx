import { useCallback, useEffect, useState } from "react";
import { Check, CreditCard, Crown, Send, Sparkles } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import type { Lang, Plan, Subscription, SubscriptionRequest } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface PricingPageProps {
  currency: string;
  lang: Lang;
}

interface PaymentMethodPublic {
  id: string;
  account_name_en: string;
  account_name_ar: string;
  account_number: string;
  instructions_en: string;
  instructions_ar: string;
  badge_en: string | null;
  badge_ar: string | null;
}

interface CurrentSubscriptionPayload {
  subscription: Subscription | null;
  announcements: Array<{
    id: string;
    title_en: string;
    title_ar: string;
    body_en: string;
    body_ar: string;
    sent_at: string;
  }>;
}

export function PricingPage({ currency, lang }: PricingPageProps) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [current, setCurrent] = useState<CurrentSubscriptionPayload | null>(null);
  const [methods, setMethods] = useState<PaymentMethodPublic[]>([]);
  const [requests, setRequests] = useState<SubscriptionRequest[]>([]);
  const [proofInputs, setProofInputs] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pl, cur, mth, reqs] = await Promise.all([
        apiFetch<Plan[]>("/api/v1/subscriptions/plans"),
        apiFetch<CurrentSubscriptionPayload>("/api/v1/subscriptions/current"),
        apiFetch<PaymentMethodPublic[]>("/api/v1/subscriptions/payment-methods"),
        apiFetch<SubscriptionRequest[]>("/api/v1/subscriptions/requests"),
      ]);
      setPlans(pl);
      setCurrent(cur);
      setMethods(mth);
      setRequests(reqs);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed to load subscription data");
    }
  }, [lang]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRequestPlan = async (planId: string) => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/v1/subscriptions/requests", {
        method: "POST",
        body: JSON.stringify({ plan_id: planId }),
      });
      setMessage(lang === "ar" ? "تم إنشاء طلب الاشتراك بنجاح. أرسل مرجع التحويل أدناه." : "Subscription request created. Submit your payment proof below.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleSubmitProof = async (reqId: string) => {
    const ref = (proofInputs[reqId] ?? "").trim();
    if (!ref) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/v1/subscriptions/requests/${reqId}/proof`, {
        method: "POST",
        body: JSON.stringify({ proof_reference: ref }),
      });
      setMessage(lang === "ar" ? "تم إرسال إثبات الدفع للمراجعة." : "Payment proof submitted for review.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const sub = current?.subscription;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <Crown className="w-5 h-5 text-amber-400" />
          {lang === "ar" ? "خطط الاشتراك والترقية" : "Plans & Subscription"}
        </h2>
        {sub && (
          <span className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-bold">
            {sub.status} {sub.plan_name ? `— ${sub.plan_name}` : ""}
            {sub.days_remaining !== null ? ` (${sub.days_remaining}d)` : ""}
          </span>
        )}
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">{error}</div>}
      {message && <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm">{message}</div>}

      {/* Platform Announcements */}
      {(current?.announcements.length ?? 0) > 0 && (
        <div className="space-y-2">
          {current!.announcements.map((a) => (
            <div key={a.id} className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs">
              <div className="font-bold text-indigo-300">{lang === "ar" ? a.title_ar : a.title_en}</div>
              <div className="text-slate-300 mt-0.5">{lang === "ar" ? a.body_ar : a.body_en}</div>
            </div>
          ))}
        </div>
      )}

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {plans.map((p) => {
          const features = lang === "ar" ? p.features_ar : p.features_en;
          const badge = lang === "ar" ? p.badge_ar : p.badge_en;
          return (
            <div
              key={p.id}
              className={`rounded-2xl p-5 border flex flex-col justify-between space-y-4 ${
                p.is_featured
                  ? "bg-gradient-to-b from-[#182238] to-[#131a2a] border-cyan-400 shadow-[0_0_24px_rgba(34,211,238,0.12)]"
                  : "bg-[#131a2a] border-slate-800"
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-extrabold text-white">{lang === "ar" ? p.name_ar : p.name_en}</h3>
                  {badge && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-bold inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      {badge}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-cyan-300">{formatMoney(p.price, currency, lang)}</span>
                  {p.list_price && Number(p.list_price) > Number(p.price) && (
                    <span className="text-xs line-through text-slate-500">{formatMoney(p.list_price, currency, lang)}</span>
                  )}
                  <span className="text-xs text-slate-400">/ {p.interval}</span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-300 pt-2 border-t border-slate-800">
                  {features.map((f, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleRequestPlan(p.id)}
                className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs transition"
              >
                {lang === "ar" ? "طلب الاشتراك في الخطة" : "Request Plan"}
              </button>
            </div>
          );
        })}
      </div>

      {/* Payment Methods (InstaPay / Wallet) */}
      {methods.length > 0 && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="font-bold text-white flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-cyan-400" />
            {lang === "ar" ? "طرق الدفع المعتمدة" : "Accepted Payment Methods"}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {methods.map((m) => (
              <div key={m.id} className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-white">{lang === "ar" ? m.account_name_ar : m.account_name_en}</span>
                  {(lang === "ar" ? m.badge_ar : m.badge_en) && (
                    <span className="px-2 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-300 font-bold">
                      {lang === "ar" ? m.badge_ar : m.badge_en}
                    </span>
                  )}
                </div>
                <div className="font-mono text-cyan-300 font-bold select-all">{m.account_number}</div>
                <div className="text-slate-400">{lang === "ar" ? m.instructions_ar : m.instructions_en}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Request History & Proof Submission */}
      <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-4">
        <h3 className="font-bold text-white">{lang === "ar" ? "سجل طلبات الاشتراك" : "Subscription Requests"}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          {(
            [
              ["PENDING", "Pending", "text-amber-300"],
              ["UNDER_REVIEW", "Under review", "text-cyan-300"],
              ["APPROVED", "Approved", "text-emerald-400"],
              ["REJECTED", "Rejected", "text-rose-400"],
              ["CANCELLED", "Cancelled", "text-slate-400"],
            ] as const
          ).map(([st, label, cls]) => (
            <div key={st} className="p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800">
              <div className="text-[11px] text-slate-400">{label}</div>
              <div className={`text-lg font-extrabold ${cls}`}>
                {requests.filter((r) => r.status === st).length}
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-2.5 text-xs">
          {requests.map((r) => (
            <div key={r.id} className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-white">
                  {r.plan_name} — {formatMoney(r.price_at_request, currency, lang)}
                </div>
                <div className="text-slate-400">
                  {formatDateTime(r.created_at, lang)}
                  {r.proof_reference ? ` • Ref: ${r.proof_reference}` : ""}
                  {r.rejection_reason ? ` • Reason: ${r.rejection_reason}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded font-bold ${
                    r.status === "APPROVED"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : r.status === "REJECTED"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {r.status}
                </span>
                {r.status === "PENDING" && (
                  <div className="flex items-center gap-1.5">
                    <input
                      placeholder={lang === "ar" ? "رقم المرجع / إنستاباي" : "Transfer Ref"}
                      value={proofInputs[r.id] ?? ""}
                      onChange={(e) => setProofInputs((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      className="bg-[#131a2a] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleSubmitProof(r.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-bold inline-flex items-center gap-1"
                    >
                      <Send className="w-3 h-3" />
                      {lang === "ar" ? "إرسال" : "Submit"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {requests.length === 0 && <div className="text-slate-500">—</div>}
        </div>
      </div>
    </div>
  );
}
