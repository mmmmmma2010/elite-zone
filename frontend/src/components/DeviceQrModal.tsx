import { useState } from "react";
import { Check, Copy, ExternalLink, Printer, QrCode, RefreshCw, X } from "lucide-react";
import { ApiError, apiFetch } from "../api/client";
import { getT } from "../i18n/translations";
import type { DeviceFloor, Lang, UserRole } from "../types";

interface DeviceQrModalProps {
  device: DeviceFloor;
  cafeName: string;
  userRole: UserRole;
  lang: Lang;
  onClose: () => void;
  onRegenerated: () => void;
}

export function DeviceQrModal({
  device,
  cafeName,
  userRole,
  lang,
  onClose,
  onRegenerated,
}: DeviceQrModalProps) {
  const t = getT(lang);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentToken, setCurrentToken] = useState(device.qr_token);

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8000";
  const orderUrl = `${origin}/order/${currentToken}`;
  const svgUrl = `/api/v1/devices/${device.id}/qr.svg?origin=${encodeURIComponent(origin)}&v=${encodeURIComponent(currentToken)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(orderUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked fallback
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await apiFetch<DeviceFloor>(`/api/v1/devices/${device.id}/regenerate-qr`, {
        method: "POST",
      });
      setCurrentToken(updated.qr_token);
      onRegenerated();
    } catch (err) {
      setError(err instanceof ApiError ? err.localized(lang) : "Failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#131a2a] border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between no-print">
          <h3 className="font-bold text-white flex items-center gap-2">
            <QrCode className="w-5 h-5 text-cyan-400" />
            {t("deviceQrTitle")}
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs no-print">
            {error}
          </div>
        )}

        {/* Printable QR Sticker Card */}
        <div
          id="qr-sticker-print"
          className="bg-white text-slate-900 rounded-2xl p-5 text-center space-y-3 border border-slate-200"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">{cafeName}</div>
          <div className="text-2xl font-extrabold text-slate-950">{device.name}</div>
          <div className="inline-block px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-bold">
            {device.device_type}
          </div>
          <div className="flex justify-center py-2">
            <img
              src={svgUrl}
              alt={`QR code for ${device.name}`}
              className="w-48 h-48 rounded-lg border border-slate-200 p-1 bg-white"
            />
          </div>
          <div className="text-xs font-bold text-slate-700">{t("scanToOrder")}</div>
        </div>

        <div className="text-[11px] font-mono text-slate-400 bg-[#0b0f19] border border-slate-800 rounded-xl px-3 py-2 truncate no-print">
          {orderUrl}
        </div>

        <div className="grid grid-cols-2 gap-2 no-print">
          <button
            type="button"
            onClick={handleCopy}
            className="py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? t("copied") : t("copyLink")}
          </button>
          <a
            href={orderUrl}
            target="_blank"
            rel="noreferrer"
            className="py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/30 text-indigo-200 text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {t("openPreview")}
          </a>
        </div>

        <div className="flex gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            {t("printSticker")}
          </button>
          {(userRole === "owner" || userRole === "manager") && (
            <button
              type="button"
              disabled={busy}
              onClick={handleRegenerate}
              className="px-3 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center gap-1"
              title={t("regenerateQr")}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
              {t("regenerateQr")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
