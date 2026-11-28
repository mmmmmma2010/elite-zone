import type { Lang } from "../types";

export function formatMoney(value: string | number | null | undefined, currency = "EGP", lang: Lang = "ar"): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const label = lang === "ar" && currency === "EGP" ? "ج.م" : currency;
  return `${safe.toFixed(2)} ${label}`;
}

export function formatDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, "0")).join(":");
}

export function elapsedSecondsSince(isoTimestamp: string, nowMs = Date.now()): number {
  const startMs = Date.parse(isoTimestamp);
  if (Number.isNaN(startMs)) return 0;
  return Math.max(0, Math.floor((nowMs - startMs) / 1000));
}

export function formatDateTime(iso: string | null | undefined, lang: Lang = "ar"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === "ar" ? "ar-EG" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
