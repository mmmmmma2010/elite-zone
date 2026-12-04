import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Building2, Check, Crown, LogIn, Megaphone, Plus, ShieldCheck, Wifi, X } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import type { AuthResponse, Lang, Plan, Subscription, SubscriptionRequest } from "../types";
import { formatDateTime } from "../utils/format";

interface SuperAdminPageProps {
  lang: Lang;
  onImpersonated: (auth: AuthResponse) => void;
}

interface PlatformDashboard {
  tenants_count: number;
  trial_count: number;
  active_paid_count: number;
  pending_requests_count: number;
  unresolved_alerts_count: number;
  offline_terminals_count: number;
}

interface PlatformTenantRow {
  id: string;
  name: string;
  phone: string | null;
  currency: string;
  created_at: string;
  users_count: number;
  subscription: Subscription | null;
}

interface PlatformAlertRow {
  id: string;
  tenant_id: string;
  severity: string;
  message: string;
  is_resolved: boolean;
  created_at: string;
}

interface PlatformOfflineTerminalRow {
  id: string;
  terminal_id: string;
  tenant_id: string;
  tenant_name: string;
  name: string;
  is_primary: boolean;
  last_sync_at: string | null;
}

export function SuperAdminPage({ lang, onImpersonated }: SuperAdminPageProps) {
  const [dashboard, setDashboard] = useState<PlatformDashboard | null>(null);
  const [tenants, setTenants] = useState<PlatformTenantRow[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [requests, setRequests] = useState<SubscriptionRequest[]>([]);
  const [alerts, setAlerts] = useState<PlatformAlertRow[]>([]);
  const [terminals, setTerminals] = useState<PlatformOfflineTerminalRow[]>([]);
  const [tab, setTab] = useState<"overview" | "tenants" | "requests" | "plans" | "comms">("overview");
  const [error, setError] = useState<string | null>(null);

  // Provision Tenant Form
  const [cafeName, setCafeName] = useState("");
  const [phone, setPhone] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [trialDays, setTrialDays] = useState("7");

  // Plan Create Form
  const [planCode, setPlanCode] = useState("");
  const [planNameEn, setPlanNameEn] = useState("");
  const [planNameAr, setPlanNameAr] = useState("");
  const [planPrice, setPlanPrice] = useState("350");
  const [planInterval, setPlanInterval] = useState("MONTHLY");

  // Announcement Form
  const [annAudience, setAnnAudience] = useState("ALL");
  const [annTitleEn, setAnnTitleEn] = useState("");
  const [annTitleAr, setAnnTitleAr] = useState("");
  const [annBodyEn, setAnnBodyEn] = useState("");
  const [annBodyAr, setAnnBodyAr] = useState("");

  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    try {
      const [d, tn, pl, rq, al, tm] = await Promise.all([
        apiFetch<PlatformDashboard>("/api/v1/platform/dashboard"),
        apiFetch<PlatformTenantRow[]>("/api/v1/platform/tenants"),
        apiFetch<Plan[]>("/api/v1/platform/plans"),
        apiFetch<SubscriptionRequest[]>("/api/v1/platform/subscription-requests"),
        apiFetch<PlatformAlertRow[]>("/api/v1/platform/alerts"),
        apiFetch<PlatformOfflineTerminalRow[]>("/api/v1/platform/offline-terminals"),
      ]);
      setDashboard(d);
      setTenants(tn);
      setPlans(pl);
      setRequests(rq);
      setAlerts(al);
      setTerminals(tm);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed to load platform data");
    }
  }, [lang]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleProvision = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/platform/tenants", {
        method: "POST",
        body: JSON.stringify({
          cafe_name: cafeName,
          phone: phone || null,
          admin_name: adminName,
          admin_username: adminUsername,
          admin_password: adminPassword,
          trial_days: Number(trialDays) || 7,
        }),
      });
      setCafeName("");
      setPhone("");
      setAdminName("");
      setAdminUsername("");
      setAdminPassword("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleImpersonate = async (tenantId: string) => {
    setError(null);
    try {
      const auth = await apiFetch<AuthResponse>(`/api/v1/platform/impersonate/${tenantId}`, {
        method: "POST",
      });
      onImpersonated(auth);
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed to impersonate");
    }
  };

  const handleApprove = async (reqId: string) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/platform/subscription-requests/${reqId}/approve`, { method: "POST" });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleReject = async (reqId: string) => {
    const reason = (rejectReason[reqId] ?? "Invalid payment proof").trim();
    setError(null);
    try {
      await apiFetch(`/api/v1/platform/subscription-requests/${reqId}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleCreatePlan = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/platform/plans", {
        method: "POST",
        body: JSON.stringify({
          code: planCode,
          name_en: planNameEn,
          name_ar: planNameAr || planNameEn,
          price: planPrice,
          interval: planInterval,
        }),
      });
      setPlanCode("");
      setPlanNameEn("");
      setPlanNameAr("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  const handleSendAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/platform/announcements", {
        method: "POST",
        body: JSON.stringify({
          audience: annAudience,
          title_en: annTitleEn,
          title_ar: annTitleAr || annTitleEn,
          body_en: annBodyEn,
          body_ar: annBodyAr || annBodyEn,
        }),
      });
      setAnnTitleEn("");
      setAnnTitleAr("");
      setAnnBodyEn("");
      setAnnBodyAr("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-fuchsia-400" />
          Platform Super-Admin Console
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["overview", "Overview"],
              ["tenants", "Tenants"],
              ["requests", "Requests"],
              ["plans", "Plans"],
              ["comms", "Announcements & Terminals"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                tab === id
                  ? "bg-fuchsia-500 text-slate-950 border-fuchsia-400"
                  : "bg-[#131a2a] border-slate-800 text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm">{error}</div>}

      {dashboard && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {[
            ["Tenants", dashboard.tenants_count, "text-white"],
            ["Trials", dashboard.trial_count, "text-amber-300"],
            ["Active Paid", dashboard.active_paid_count, "text-emerald-400"],
            ["Pending Reqs", dashboard.pending_requests_count, "text-cyan-300"],
            ["Alerts", dashboard.unresolved_alerts_count, "text-rose-400"],
            ["Terminals", dashboard.offline_terminals_count, "text-indigo-300"],
          ].map(([label, val, cls]) => (
            <div key={String(label)} className="p-3.5 rounded-2xl bg-[#131a2a] border border-slate-800">
              <div className="text-[11px] text-slate-400">{label}</div>
              <div className={`text-xl font-extrabold mt-1 ${cls}`}>{val}</div>
            </div>
          ))}
        </div>
      )}

      {tab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              Platform Alerts ({alerts.length})
            </h3>
            <div className="space-y-2 text-xs">
              {alerts.map((a) => (
                <div key={a.id} className="p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800 flex justify-between">
                  <div>
                    <span className="font-bold text-rose-300 me-2">[{a.severity}]</span>
                    <span className="text-slate-200">{a.message}</span>
                  </div>
                  <span className="text-slate-500">{formatDateTime(a.created_at, lang)}</span>
                </div>
              ))}
              {alerts.length === 0 && <div className="text-slate-500">—</div>}
            </div>
          </div>

          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-white flex items-center gap-2">
              <Wifi className="w-4 h-4 text-cyan-400" />
              Offline Terminals ({terminals.length})
            </h3>
            <div className="space-y-2 text-xs">
              {terminals.map((tm) => (
                <div key={tm.id} className="p-2.5 rounded-xl bg-[#0b0f19] border border-slate-800 flex justify-between">
                  <div>
                    <div className="font-bold text-white">{tm.name} ({tm.tenant_name})</div>
                    <div className="text-slate-400 font-mono">{tm.terminal_id}</div>
                  </div>
                  <span className="text-emerald-300">{tm.is_primary ? "PRIMARY" : "SECONDARY"}</span>
                </div>
              ))}
              {terminals.length === 0 && <div className="text-slate-500">—</div>}
            </div>
          </div>
        </div>
      )}

      {tab === "tenants" && (
        <div className="space-y-4">
          <form onSubmit={handleProvision} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
            <input required placeholder="Cafe Name" value={cafeName} onChange={(e) => setCafeName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input required placeholder="Admin Name" value={adminName} onChange={(e) => setAdminName(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input required placeholder="Admin Username" value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input required type="password" placeholder="Password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <div className="flex gap-1.5">
              <input type="number" min="1" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} className="w-16 bg-[#0b0f19] border border-slate-700 rounded-xl px-2 py-2 text-xs" />
              <button type="submit" className="flex-1 py-2 rounded-xl bg-fuchsia-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                Provision
              </button>
            </div>
          </form>

          <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 text-start">Tenant</th>
                  <th className="py-2 text-start">Users</th>
                  <th className="py-2 text-start">Subscription</th>
                  <th className="py-2 text-end">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {tenants.map((tn) => (
                  <tr key={tn.id}>
                    <td className="py-2.5">
                      <div className="font-bold text-white flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-cyan-400" />
                        {tn.name}
                      </div>
                      <div className="text-slate-400">{tn.phone || "—"}</div>
                    </td>
                    <td className="py-2.5">{tn.users_count}</td>
                    <td className="py-2.5">
                      <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-bold">
                        {tn.subscription?.status ?? "NONE"} {tn.subscription?.plan_name ? `(${tn.subscription.plan_name})` : ""}
                      </span>
                    </td>
                    <td className="py-2.5 text-end">
                      <button
                        type="button"
                        onClick={() => handleImpersonate(tn.id)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-bold inline-flex items-center gap-1"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        Login As
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "requests" && (
        <div className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
          {requests.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-bold text-white">
                  {r.tenant_name} — {r.plan_name} ({r.price_at_request})
                </div>
                <div className="text-slate-400">
                  Status: {r.status} • Proof: {r.proof_reference || "—"}
                </div>
              </div>
              {r.status !== "APPROVED" && r.status !== "REJECTED" && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleApprove(r.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <input
                    placeholder="Reject reason"
                    value={rejectReason[r.id] ?? ""}
                    onChange={(e) => setRejectReason((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    className="bg-[#131a2a] border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleReject(r.id)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500 text-white font-bold inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
          {requests.length === 0 && <div className="text-xs text-slate-500">—</div>}
        </div>
      )}

      {tab === "plans" && (
        <div className="space-y-4">
          <form onSubmit={handleCreatePlan} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-4 grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
            <input required placeholder="Code" value={planCode} onChange={(e) => setPlanCode(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input required placeholder="Name EN" value={planNameEn} onChange={(e) => setPlanNameEn(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input placeholder="Name AR" value={planNameAr} onChange={(e) => setPlanNameAr(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input required type="number" placeholder="Price" value={planPrice} onChange={(e) => setPlanPrice(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <select value={planInterval} onChange={(e) => setPlanInterval(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs">
              <option value="MONTHLY">MONTHLY</option>
              <option value="YEARLY">YEARLY</option>
              <option value="LIFETIME">LIFETIME</option>
            </select>
            <button type="submit" className="py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1">
              <Crown className="w-3.5 h-3.5" />
              Add Plan
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {plans.map((p) => (
              <div key={p.id} className="p-4 rounded-2xl bg-[#131a2a] border border-slate-800">
                <div className="font-bold text-white">{p.name_en} ({p.code})</div>
                <div className="text-cyan-300 font-extrabold mt-1">{p.price} — {p.interval}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "comms" && (
        <form onSubmit={handleSendAnnouncement} className="bg-[#131a2a] border border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-amber-400" />
            Broadcast Announcement
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <select value={annAudience} onChange={(e) => setAnnAudience(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs">
              <option value="ALL">ALL</option>
              <option value="TRIAL">TRIAL</option>
              <option value="ACTIVE">ACTIVE</option>
            </select>
            <input required placeholder="Title EN" value={annTitleEn} onChange={(e) => setAnnTitleEn(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <input placeholder="Title AR" value={annTitleAr} onChange={(e) => setAnnTitleAr(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <textarea required placeholder="Body EN" value={annBodyEn} onChange={(e) => setAnnBodyEn(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
            <textarea placeholder="Body AR" value={annBodyAr} onChange={(e) => setAnnBodyAr(e.target.value)} className="bg-[#0b0f19] border border-slate-700 rounded-xl px-3 py-2 text-xs" />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs">
            Broadcast
          </button>
        </form>
      )}
    </div>
  );
}
