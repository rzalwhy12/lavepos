"use client";

import React, { useState } from "react";
import {
  Download,
  FileText,
  Loader2,
  MessageCircle,
  Printer,
  Receipt,
  Share2,
} from "lucide-react";
import type { PublicReceipt } from "@/types/database";
import {
  buildWhatsAppUrl,
  formatReceiptWhatsAppText,
} from "@/lib/whatsapp";
import {
  printReceiptInPlace,
  type PrintableReceiptData,
  type PrintPaperSize,
} from "@/lib/print-receipt";
import {
  downloadBlob,
  generateReceiptImageBlob,
  shareReceiptWithImageToWhatsApp,
} from "@/lib/receipt-image";
import { cn, getAppBaseUrl } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";

const PAPER_OPTIONS: {
  value: PrintPaperSize;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: "thermal58", label: "Thermal 58mm", icon: Receipt },
  { value: "thermal80", label: "Thermal 80mm", icon: Receipt },
  { value: "a4", label: "Kertas A4", icon: FileText },
];

export function ReceiptActions({ receipt }: { receipt: PublicReceipt }) {
  const toast = useToast();
  const [paperSize, setPaperSize] = useState<PrintPaperSize>("thermal80");
  const [sendingWa, setSendingWa] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const receiptUrl = `${getAppBaseUrl()}/r/${receipt.receipt_token}`;
  const messageText = formatReceiptWhatsAppText({
    businessName: receipt.business.name,
    businessAddress: receipt.business.address,
    invoiceNumber: receipt.invoice_number,
    createdAt: receipt.created_at,
    cashierName: receipt.cashier_name,
    customerName: receipt.customer_name,
    paymentMethod: receipt.payment_method,
    items: receipt.items,
    subtotal: receipt.subtotal,
    discountAmount: receipt.discount_amount,
    taxEnabled: receipt.tax_enabled,
    taxName: receipt.tax_name,
    taxRate: receipt.tax_rate,
    taxMode: receipt.tax_mode,
    taxAmount: receipt.tax_amount,
    totalAmount: receipt.total_amount,
    cashReceived: receipt.cash_received,
    changeAmount: receipt.change_amount,
    receiptUrl,
    footer: receipt.business.receipt_footer,
  });
  const waHref = buildWhatsAppUrl(receipt.customer_phone, messageText);

  const printableData: PrintableReceiptData = {
    businessName: receipt.business.name,
    businessPhone: receipt.business.phone,
    businessAddress: receipt.business.address,
    businessLogoUrl: receipt.business.logo_url,
    receiptFooter: receipt.business.receipt_footer,
    invoiceNumber: receipt.invoice_number,
    status: receipt.status,
    createdAt: receipt.created_at,
    cashierName: receipt.cashier_name,
    customerName: receipt.customer_name,
    paymentMethod: receipt.payment_method,
    items: receipt.items,
    subtotal: receipt.subtotal,
    discountAmount: receipt.discount_amount,
    taxEnabled: receipt.tax_enabled,
    taxName: receipt.tax_name,
    taxRate: receipt.tax_rate,
    taxMode: receipt.tax_mode,
    taxAmount: receipt.tax_amount,
    totalAmount: receipt.total_amount,
    cashReceived: receipt.cash_received,
    changeAmount: receipt.change_amount,
  };

  const handleSendWaWithPhoto = async () => {
    setSendingWa(true);
    try {
      const outcome = await shareReceiptWithImageToWhatsApp({
        data: printableData,
        waUrl: waHref,
        messageText,
      });
      if (outcome === "clipboard_and_wa") {
        toast.success(
          "Foto nota disalin & diunduh!",
          "Di WhatsApp Web tinggal tekan Ctrl+V untuk melampirkan foto nota."
        );
      } else if (outcome === "downloaded_and_wa") {
        toast.info(
          "Foto nota diunduh",
          "Lampirkan file PNG yang terunduh di chat WhatsApp yang terbuka."
        );
      }
    } catch {
      window.open(waHref, "_blank", "noopener,noreferrer");
    } finally {
      setSendingWa(false);
    }
  };

  const handleDownloadPhoto = async () => {
    setDownloading(true);
    try {
      const blob = await generateReceiptImageBlob(printableData);
      downloadBlob(
        blob,
        `nota-${receipt.invoice_number.replace(/[^a-zA-Z0-9_-]/g, "")}.png`
      );
      toast.success("Foto nota (PNG) diunduh!");
    } catch {
      toast.error("Gagal membuat foto nota.");
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(receiptUrl);
      toast.success("Link nota disalin!");
    } catch {
      toast.error("Tidak dapat menyalin link otomatis.");
    }
  };

  return (
    <div className="no-print mt-5 space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
      {/* Pilihan ukuran kertas cetak */}
      <div>
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Ukuran Kertas Cetak
        </p>
        <div className="grid grid-cols-3 gap-2">
          {PAPER_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = paperSize === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPaperSize(opt.value)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition",
                  active
                    ? "border-navy-900 bg-navy-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-navy-50"
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={handleSendWaWithPhoto}
          disabled={sendingWa}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-60"
        >
          {sendingWa ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <MessageCircle className="h-4 w-4" />
          )}
          Kirim WA + Foto Nota
        </button>
        <button
          type="button"
          onClick={() => printReceiptInPlace(printableData, paperSize)}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-navy-900 px-4 py-3 text-sm font-bold text-white hover:bg-navy-800"
        >
          <Printer className="h-4 w-4" />
          Cetak Struk
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleDownloadPhoto}
          disabled={downloading}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-navy-800 hover:bg-navy-50 disabled:opacity-60"
        >
          {downloading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          Unduh Foto PNG
        </button>
        <button
          type="button"
          onClick={handleCopyLink}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <Share2 className="h-3.5 w-3.5" />
          Salin Link Nota
        </button>
      </div>
    </div>
  );
}
