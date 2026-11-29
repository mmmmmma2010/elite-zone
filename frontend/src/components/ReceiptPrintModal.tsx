import { Printer, X } from "lucide-react";
import { getT } from "../i18n/translations";
import type { Lang, SessionDetail, TenantInfo } from "../types";
import { formatDateTime, formatMoney } from "../utils/format";

interface ReceiptPrintModalProps {
  receipt: SessionDetail;
  tenant: TenantInfo;
  cashierName: string;
  lang: Lang;
  onClose: () => void;
}

export function ReceiptPrintModal({
  receipt,
  tenant,
  cashierName,
  lang,
  onClose,
}: ReceiptPrintModalProps) {
  const t = getT(lang);
  const currency = tenant.currency;
  const paperClass =
    tenant.paper_size === "58MM"
      ? "paper-58mm"
      : tenant.paper_size === "A4"
        ? "paper-a4"
        : "paper-80mm";

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#131a2a] border border-slate-700 rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4 no-print">
          <h3 className="font-bold text-white">
            {t("printReceipt")} ({tenant.paper_size})
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          id="thermal-receipt"
          className={`${paperClass} bg-white text-black rounded-xl p-4 text-xs space-y-3 font-mono`}
        >
          <div className="text-center border-b border-dashed border-gray-400 pb-2">
            <div className="text-base font-extrabold">{tenant.receipt_header || tenant.name}</div>
            {receipt.invoice_number && <div className="font-bold text-xs">{receipt.invoice_number}</div>}
            <div className="text-[10px] text-gray-600">{formatDateTime(receipt.ended_at, lang)}</div>
          </div>

          <div className="space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span>Device:</span>
              <span className="font-bold">{receipt.device_name}</span>
            </div>
            <div className="flex justify-between">
              <span>Cashier:</span>
              <span>{cashierName}</span>
            </div>
          </div>

          <div className="border-t border-dashed border-gray-400 pt-2 space-y-1">
            <div className="font-bold">{t("gamingTotal")}:</div>
            {receipt.segments.map((seg) => (
              <div key={seg.id} className="flex justify-between text-[11px]">
                <span>
                  {seg.device_name || receipt.device_name} ({seg.mode}
                  {seg.mode === "match" ? ` x${seg.match_count}` : ""})
                </span>
                <span>{formatMoney(seg.subtotal, currency, lang)}</span>
              </div>
            ))}
          </div>

          {receipt.orders.filter((o) => o.status === "confirmed").length > 0 && (
            <div className="border-t border-dashed border-gray-400 pt-2 space-y-1">
              <div className="font-bold">{t("ordersTotal")}:</div>
              {receipt.orders
                .filter((o) => o.status === "confirmed")
                .flatMap((o) => o.items)
                .map((item) => (
                  <div key={item.id} className="flex justify-between text-[11px]">
                    <span>
                      {item.qty}x {item.item_name_snapshot}
                    </span>
                    <span>{formatMoney(item.line_total, currency, lang)}</span>
                  </div>
                ))}
            </div>
          )}

          <div className="border-t border-dashed border-gray-400 pt-2 space-y-1">
            <div className="flex justify-between">
              <span>{t("gamingTotal")}:</span>
              <span>{formatMoney(receipt.gaming_total, currency, lang)}</span>
            </div>
            <div className="flex justify-between">
              <span>{t("ordersTotal")}:</span>
              <span>{formatMoney(receipt.orders_total, currency, lang)}</span>
            </div>
            {Number(receipt.discount_amount) > 0 && (
              <div className="flex justify-between text-red-700">
                <span>{t("discount")}:</span>
                <span>-{formatMoney(receipt.discount_amount, currency, lang)}</span>
              </div>
            )}
            {Number(receipt.service_charge) > 0 && (
              <div className="flex justify-between">
                <span>{t("serviceCharge")}:</span>
                <span>{formatMoney(receipt.service_charge, currency, lang)}</span>
              </div>
            )}
            {Number(receipt.rounding_adjustment) > 0 && (
              <div className="flex justify-between">
                <span>{t("roundingLabel")}:</span>
                <span>+{formatMoney(receipt.rounding_adjustment, currency, lang)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-extrabold border-t border-gray-400 pt-1">
              <span>{t("grandTotal")}:</span>
              <span>{formatMoney(receipt.grand_total, currency, lang)}</span>
            </div>
            {receipt.payments && receipt.payments.length > 0 && (
              <div className="pt-1 text-[10px] text-gray-700 space-y-0.5">
                {receipt.payments.map((p, i) => (
                  <div key={i} className="flex justify-between">
                    <span className="uppercase">{p.method}</span>
                    <span>{formatMoney(p.amount, currency, lang)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="text-center text-[10px] text-gray-600 pt-2 border-t border-dashed border-gray-400">
            {tenant.receipt_footer || "شكراً لزيارتكم — Thank you for playing!"}
          </div>
        </div>

        <div className="flex gap-2 mt-4 no-print">
          <button
            onClick={() => window.print()}
            className="flex-1 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold flex items-center justify-center gap-2"
          >
            <Printer className="w-4 h-4" />
            {t("printReceipt")}
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
          >
            {t("cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
