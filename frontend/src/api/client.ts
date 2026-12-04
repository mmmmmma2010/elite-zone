import { useEffect, useRef } from "react";
import type { Lang } from "../types";

export class ApiError extends Error {
  status: number;
  code: string;
  messageAr: string;
  messageEn: string;

  constructor(status: number, code: string, messageAr: string, messageEn: string) {
    super(messageEn);
    this.status = status;
    this.code = code;
    this.messageAr = messageAr;
    this.messageEn = messageEn;
  }

  localized(lang: Lang): string {
    return lang === "ar" ? this.messageAr : this.messageEn;
  }
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let code = "HTTP_ERROR";
    let msgAr = "حدث خطأ غير متوقع";
    let msgEn = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (Array.isArray(data?.detail) && data.detail.length > 0) {
        const first = data.detail[0];
        const raw = typeof first?.msg === "string" ? first.msg : "";
        const cleaned = raw.replace(/^Value error,\s*/i, "").trim();
        if (cleaned) {
          msgAr = cleaned;
          msgEn = cleaned;
        }
      } else if (data?.detail && typeof data.detail === "object") {
        code = data.detail.code ?? code;
        msgAr = data.detail.message_ar ?? msgAr;
        msgEn = data.detail.message_en ?? msgEn;
      } else if (typeof data?.detail === "string") {
        msgAr = data.detail;
        msgEn = data.detail;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(res.status, code, msgAr, msgEn);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export function useFloorWebSocket(enabled: boolean, onEvent: (event: { event: string; payload?: unknown }) => void): void {
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/ws/floor`);
      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          handlerRef.current(parsed);
        } catch {
          // ignore malformed messages
        }
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [enabled]);
}
