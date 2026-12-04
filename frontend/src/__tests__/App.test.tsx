import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { CommandPalette } from "../components/CommandPalette";
import { DeviceCard } from "../components/DeviceCard";
import { Layout } from "../components/Layout";
import { SessionDetailModal } from "../components/SessionDetailModal";
import { translations } from "../i18n/translations";
import { CustomersPage } from "../pages/CustomersPage";
import { GuestQrOrderPage } from "../pages/GuestQrOrderPage";
import { InventoryPage } from "../pages/InventoryPage";
import { LoginPage } from "../pages/LoginPage";
import { PosPage } from "../pages/PosPage";
import { ShiftsExpensesPage } from "../pages/ShiftsExpensesPage";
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
    const pwInput = document.querySelector('input[autocomplete="current-password"]') as HTMLInputElement;
    expect(pwInput.value).toBe("");
    expect(pwInput.type).toBe("password");
    fireEvent.change(pwInput, { target: { value: "s3cret-pass" } });
    const toggleBtn = screen.getByRole("button", { name: "Show password" });
    fireEvent.click(toggleBtn);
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

  it("renders Layout header above main content so Logout dropdown is clickable", () => {
    const onLogout = vi.fn();
    const { container } = render(
      <Layout
        user={{
          id: "u-1",
          tenant_id: "t-1",
          name: "Owner User",
          username: "owner",
          role: "owner",
          permissions: [],
          is_active: true,
          created_at: "2026-12-01T00:00:00Z",
        }}
        tenant={{
          id: "t-1",
          name: "PS-Cafe-Pro Arena",
          currency: "EGP",
          currency_symbol: "ج.م",
          timezone: "Africa/Cairo",
          rounding_minutes: 1,
          round_to_nearest_5: false,
          discount_enabled: true,
          service_enabled: false,
          service_type: "PERCENTAGE",
          service_value: "0.00",
          print_enabled: true,
          paper_size: "80MM",
          auto_print: false,
        }}
        activeShift={{ id: "sh-1", opened_at: "2026-12-01T08:00:00Z", opening_float: "100.00", status: "open" }}
        impersonating={false}
        connState="online"
        lowStockCount={0}
        pendingQrCount={0}
        activeTab="floor"
        lang="ar"
        onExitImpersonation={vi.fn()}
        onOpenCommandPalette={vi.fn()}
        onSelectTab={vi.fn()}
        onToggleLang={vi.fn()}
        onOpenShiftModal={vi.fn()}
        onLogout={onLogout}
      >
        <div>Body</div>
      </Layout>,
    );

    const header = container.querySelector("header");
    const main = container.querySelector("main");
    expect(header?.className).toContain("z-40");
    expect(main?.className).toContain("z-0");

    fireEvent.click(screen.getByRole("button", { name: /Owner User/ }));
    const menu = screen.getByRole("menu");
    expect(menu.className).toContain("z-50");
    fireEvent.click(screen.getByText("خروج"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("validates customer form, warns before archiving balance, and localizes ledger", async () => {
    const customers = [
      {
        id: "c-1",
        name: "QA Test Customer",
        phone: "01001122334",
        balance: "20.00",
        notes: null,
        archived_at: null,
        created_at: "2026-12-01T00:00:00Z",
      },
    ];
    const mockFetch = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
      const path = String(url);
      if (path.includes("/ledger")) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: "tx-1",
              customer_id: "c-1",
              shift_id: "sh-1",
              session_id: null,
              tx_type: "topup",
              payment_method: "cash",
              amount: "20.00",
              notes: null,
              created_at: "2026-12-01T10:00:00Z",
            },
          ],
        };
      }
      return { ok: true, status: 200, json: async () => customers };
    });
    vi.stubGlobal("fetch", mockFetch);

    render(<CustomersPage customers={customers} currency="EGP" lang="ar" onRefresh={vi.fn()} />);

    await waitFor(() => expect(screen.getByText("QA Test Customer")).toBeInTheDocument());

    // Open Add Customer modal -> blank name shows inline error without POST
    fireEvent.click(screen.getByRole("button", { name: /إضافة عميل/ }));
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    expect(screen.getByText(/يرجى إدخال اسم العميل/)).toBeInTheDocument();

    // Invalid phone "abc" shows inline error without POST
    fireEvent.change(screen.getByPlaceholderText("اسم العميل"), { target: { value: "علي حسن" } });
    fireEvent.change(screen.getByPlaceholderText(/رقم الهاتف/), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    expect(screen.getByText(/رقم الهاتف غير صحيح/)).toBeInTheDocument();
    expect(
      mockFetch.mock.calls.some(
        ([u, init]) => String(u) === "/api/v1/customers" && (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));

    // Archiving customer with 20 EGP credit opens confirmation warning
    fireEvent.click(screen.getByRole("button", { name: /أرشفة/ }));
    expect(screen.getByText(/تنبيه: هذا العميل لديه رصيد حالي/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));

    // Ledger shows Arabic tx_type & payment method
    fireEvent.click(screen.getByRole("button", { name: "كشف الحساب" }));
    await waitFor(() => {
      expect(screen.getByText("شحن رصيد (نقدي)")).toBeInTheDocument();
    });
  });

  it("shows validation error on invalid expense instead of failing silently", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] });
    vi.stubGlobal("fetch", mockFetch);

    render(<ShiftsExpensesPage currency="EGP" lang="ar" onOpenShiftModal={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "تسجيل مصروف" }));
    expect(screen.getByText(/يرجى إدخال مبلغ صحيح أكبر من صفر/)).toBeInTheDocument();
    expect(
      mockFetch.mock.calls.some(
        ([u, init]) => String(u) === "/api/v1/expenses" && (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
  });

  it("shows validation error inside POS void modal when reason is empty", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        {
          id: "ord-12345678",
          shift_id: "sh-1",
          session_id: null,
          idempotency_key: "k1",
          order_type: "takeaway",
          source: "staff",
          payment_method: "cash",
          status: "confirmed",
          total_amount: "25.00",
          total_cogs: "10.00",
          void_reason: null,
          created_at: "2026-12-01T10:00:00Z",
          items: [{ id: "oi-1", menu_item_id: "m-1", item_name_snapshot: "إندومي", qty: 1, unit_price: "25.00", unit_cogs: "10.00", line_total: "25.00" }],
          low_stock_alerts: [],
        },
      ],
    });
    vi.stubGlobal("fetch", mockFetch);

    render(
      <PosPage
        categories={[]}
        menuItems={[]}
        userRole="manager"
        currency="EGP"
        lang="ar"
        onOrderCompleted={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("إلغاء الطلب (Void)")).toBeInTheDocument());
    fireEvent.click(screen.getByText("إلغاء الطلب (Void)"));
    fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));
    expect(screen.getByText(/يرجى كتابة سبب الإلغاء/)).toBeInTheDocument();
  });

  it("sends actual_qty when performing stocktake adjustment in InventoryPage", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    vi.stubGlobal("fetch", mockFetch);

    render(
      <InventoryPage
        inventory={[
          {
            id: "inv-indomie",
            name_ar: "إندومي",
            name_en: "Indomie Noodles",
            unit: "pcs",
            current_qty: "57.00",
            min_threshold: "6.00",
            unit_cost: "10.00",
            is_active: true,
            is_low_stock: false,
            updated_at: "2026-12-01T10:00:00Z",
          },
        ]}
        categories={[]}
        menuItems={[]}
        userRole="owner"
        currency="EGP"
        lang="ar"
        onRefresh={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "شراء / إضافة رصيد" }));
    fireEvent.click(screen.getByRole("button", { name: "تسوية جرد" }));
    const qtyField = screen.getByDisplayValue("57.00") as HTMLInputElement;
    fireEvent.change(qtyField, { target: { value: "29" } });
    fireEvent.change(screen.getByPlaceholderText("ملاحظات"), { target: { value: "جرد فعلي" } });
    fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));

    await waitFor(() => {
      const postCall = mockFetch.mock.calls.find(([u]) => String(u).includes("/adjust"));
      expect(postCall).toBeDefined();
      const body = JSON.parse(String((postCall?.[1] as RequestInit)?.body));
      expect(body).toEqual({ movement_type: "adjustment", actual_qty: "29.00", reason: "جرد فعلي" });
    });
  });

  it("blocks session checkout when discount exceeds subtotal or is negative", () => {
    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    render(
      <SessionDetailModal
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
          active_session: {
            id: "sess-1",
            device_id: "dev-1",
            device_name: "PS5 - 01",
            shift_id: "sh-1",
            customer_id: null,
            billing_mode: "match",
            planned_minutes: null,
            started_at: "2026-12-01T10:00:00Z",
            paused_at: null,
            ended_at: null,
            status: "active",
            current_mode: "match",
            gaming_total: "25.00",
            orders_total: "0.00",
            discount_amount: "0.00",
            service_charge: "0.00",
            rounding_adjustment: "0.00",
            grand_total: "25.00",
            discount_reason: null,
            payment_method: null,
            payments: [],
            reward_redeemed: [],
            segments: [],
            orders: [],
          },
        }}
        allDevices={[]}
        menuItems={[]}
        customers={[]}
        rewards={[]}
        user={{
          id: "u-1",
          tenant_id: "t-1",
          name: "Owner",
          username: "owner",
          role: "owner",
          permissions: ["apply_discounts"],
          is_active: true,
          created_at: "2026-12-01T00:00:00Z",
        }}
        tenant={{
          id: "t-1",
          name: "Arena",
          currency: "EGP",
          currency_symbol: "ج.م",
          timezone: "Africa/Cairo",
          rounding_minutes: 1,
          round_to_nearest_5: false,
          discount_enabled: true,
          service_enabled: false,
          service_type: "PERCENTAGE",
          service_value: "0.00",
          print_enabled: true,
          paper_size: "80MM",
          auto_print: false,
        }}
        lang="ar"
        onClose={vi.fn()}
        onUpdated={vi.fn()}
        onCheckedOut={vi.fn()}
      />,
    );

    const discInput = screen.getByDisplayValue("0") as HTMLInputElement;
    fireEvent.change(discInput, { target: { value: "500" } });
    fireEvent.change(screen.getByPlaceholderText("سبب الخصم (إلزامي)"), { target: { value: "اختبار" } });
    fireEvent.click(screen.getByRole("button", { name: /إنهاء وتحصيل الفاتورة/ }));

    expect(screen.getByText(/الخصم لا يمكن أن يتجاوز إجمالي الفاتورة/)).toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
