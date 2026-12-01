import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { CommandPalette } from "../components/CommandPalette";
import { DeviceCard } from "../components/DeviceCard";
import { translations } from "../i18n/translations";
import { GuestQrOrderPage } from "../pages/GuestQrOrderPage";
import { LoginPage } from "../pages/LoginPage";
import { formatDuration, formatMoney } from "../utils/format";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PS-Cafe-Pro Frontend", () => {
  it("has complete Arabic and English translation keys", () => {
    const arKeys = Object.keys(translations.ar).sort();
    const enKeys = Object.keys(translations.en).sort();
    expect(arKeys).toEqual(enKeys);
  });

  it("formats durations and currency accurately", () => {
    expect(formatDuration(0)).toBe("00:00:00");
    expect(formatDuration(3665)).toBe("01:01:05");
    expect(formatMoney("60.5", "EGP", "ar")).toBe("60.50 ج.م");
    expect(formatMoney("60.5", "EGP", "en")).toBe("60.50 EGP");
  });

  it("renders LoginPage in Arabic RTL with demo role buttons", () => {
    render(<LoginPage lang="ar" onToggleLang={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.getByText("PS-Cafe-Pro")).toBeInTheDocument();
    expect(screen.getByText("تسجيل الدخول للنظام")).toBeInTheDocument();
    expect(screen.getByText("صاحب المكان")).toBeInTheDocument();
    expect(screen.getByText("كاشير")).toBeInTheDocument();
  });

  it("renders GuestQrOrderPage with device menu and live session receipt", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        cafe_name: "PS-Cafe-Pro Arena",
        currency: "EGP",
        device_id: "dev-1",
        device_name: "PS5 - 01",
        device_type: "PS5",
        has_active_session: true,
        session_status: "active",
        started_at: "2026-11-28T14:00:00Z",
        gaming_total: "30.00",
        orders_total: "25.00",
        grand_total: "55.00",
        categories: [{ id: "cat-1", name_ar: "مشروبات ساخنة", name_en: "Hot Drinks", sort_order: 1 }],
        items: [
          {
            id: "item-1",
            category_id: "cat-1",
            name_ar: "قهوة تركي",
            name_en: "Turkish Coffee",
            price: "25.00",
            made_to_order: true,
            stock_status: "IN_STOCK",
          },
        ],
        session_orders: [],
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<GuestQrOrderPage qrToken="test-token" lang="ar" onToggleLang={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByText("PS5 - 01")).toBeInTheDocument();
    });
    expect(screen.getByText("قهوة تركي")).toBeInTheDocument();
    expect(screen.getByText(/55\.00 ج\.م/)).toBeInTheDocument();
  });

  it("renders CommandPalette with navigation tabs, devices, and customers", () => {
    render(
      <CommandPalette
        open={true}
        lang="en"
        devices={[
          {
            id: "dev-1",
            name: "PS5 - 01",
            device_type: "PS5",
            rate_single: "60.00",
            rate_multi: "80.00",
            rate_match: "25.00",
            supports_matches: true,
            status: "available",
            sort_order: 1,
            qr_token: "tok-1",
            active_session: null,
          },
        ]}
        customers={[
          {
            id: "cust-1",
            name: "Ahmed Ali",
            phone: "01000000001",
            balance: "0.00",
            notes: null,
            archived_at: null,
            created_at: "2026-11-28T14:00:00Z",
          },
        ]}
        availableTabs={[{ id: "floor", label: "Floor" }]}
        onClose={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );
    expect(screen.getByPlaceholderText("Search pages, stations, or customers...")).toBeInTheDocument();
    expect(screen.getByText("PS5 - 01")).toBeInTheDocument();
    expect(screen.getByText("Ahmed Ali")).toBeInTheDocument();
  });

  it("toggles password visibility on LoginPage and renders DeviceCard quick actions", () => {
    render(<LoginPage lang="en" onToggleLang={vi.fn()} onSuccess={vi.fn()} />);
    const toggleBtn = screen.getByRole("button", { name: "Show password" });
    fireEvent.click(toggleBtn);
    const pwInput = screen.getByDisplayValue("owner123") as HTMLInputElement;
    expect(pwInput.type).toBe("text");

    const onQuickStartOpen = vi.fn();
    render(
      <DeviceCard
        device={{
          id: "dev-1",
          name: "PS5 - 01",
          device_type: "PS5",
          rate_single: "60.00",
          rate_multi: "80.00",
          rate_match: "25.00",
          supports_matches: true,
          status: "available",
          sort_order: 1,
          qr_token: "tok-1",
          active_session: null,
        }}
        currency="EGP"
        lang="en"
        onStart={vi.fn()}
        onQuickStartOpen={onQuickStartOpen}
        onStartTimed={vi.fn()}
        onStartWithCustomer={vi.fn()}
        onManage={vi.fn()}
        onShowQr={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("START OPEN"));
    expect(onQuickStartOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText("SET TIME")).toBeInTheDocument();
  });

  it("renders AnimatedNumber and live DeviceCard indicators for timed and open sessions", async () => {
    const { rerender } = render(<AnimatedNumber value={12} format={(n) => `${Math.round(n)} units`} durationMs={0} />);
    expect(screen.getByText("12 units")).toBeInTheDocument();
    rerender(<AnimatedNumber value={25} format={(n) => `${Math.round(n)} units`} durationMs={0} />);
    await waitFor(() => {
      expect(screen.getByText("25 units")).toBeInTheDocument();
    });

    const baseSession = {
      id: "sess-1",
      device_id: "dev-1",
      device_name: "PS5 - 01",
      shift_id: "shift-1",
      customer_id: null,
      started_at: new Date(Date.now() - 15 * 60_000).toISOString(),
      paused_at: null,
      ended_at: null,
      status: "active" as const,
      current_mode: "single" as const,
      gaming_total: "20.00",
      orders_total: "0.00",
      discount_amount: "0.00",
      service_charge: "0.00",
      rounding_adjustment: "0.00",
      grand_total: "20.00",
      discount_reason: null,
      payment_method: null,
      payments: [],
      reward_redeemed: [],
      segments: [],
      orders: [],
    };

    const { rerender: rerenderCard } = render(
      <DeviceCard
        device={{
          id: "dev-1",
          name: "PS5 - 01",
          device_type: "PS5",
          rate_single: "60.00",
          rate_multi: "80.00",
          rate_match: "25.00",
          supports_matches: true,
          status: "occupied",
          sort_order: 1,
          qr_token: "tok-1",
          active_session: { ...baseSession, billing_mode: "timed", planned_minutes: 60 },
        }}
        currency="EGP"
        lang="en"
        onStart={vi.fn()}
        onManage={vi.fn()}
        onShowQr={vi.fn()}
      />,
    );
    expect(screen.getByTestId("session-progress")).toBeInTheDocument();
    expect(screen.queryByTestId("session-live-eq")).not.toBeInTheDocument();

    rerenderCard(
      <DeviceCard
        device={{
          id: "dev-1",
          name: "PS5 - 01",
          device_type: "PS5",
          rate_single: "60.00",
          rate_multi: "80.00",
          rate_match: "25.00",
          supports_matches: true,
          status: "occupied",
          sort_order: 1,
          qr_token: "tok-1",
          active_session: { ...baseSession, billing_mode: "open", planned_minutes: null },
        }}
        currency="EGP"
        lang="en"
        onStart={vi.fn()}
        onManage={vi.fn()}
        onShowQr={vi.fn()}
      />,
    );
    expect(screen.getByTestId("session-live-eq")).toBeInTheDocument();
    expect(screen.queryByTestId("session-progress")).not.toBeInTheDocument();
  });
});
