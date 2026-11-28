import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { translations } from "../i18n/translations";
import { LoginPage } from "../pages/LoginPage";
import { formatDuration, formatMoney } from "../utils/format";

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
});
