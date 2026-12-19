"use client";

import React, { useEffect, useState } from "react";
import {
  Copy,
  Download,
  Loader2,
  Printer,
  QrCode,
  Store,
} from "lucide-react";
import {
  generateMenuQrDataUrl,
  generateMenuQrPlainBlob,
  generateMenuQrPosterBlob,
  printMenuQrPoster,
} from "@/lib/menu-qr";
import { downloadBlob } from "@/lib/receipt-image";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";

interface MenuQrModalProps {
  open: boolean;
  onClose: () => void;
  businessName: string;
  businessSlug: string;
  businessAddress?: string | null;
  businessLogoUrl?: string | null;
  menuUrl: string;
}

export function MenuQrModal({
  open,
  onClose,
  businessName,
  businessSlug,
  businessAddress,
  businessLogoUrl,
  menuUrl,
}: MenuQrModalProps) {
  const toast = useToast();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    "poster" | "plain" | "print" | null
  >(null);

  useEffect(() => {
    if (!open || !menuUrl) return;
    let active = true;
    setQrDataUrl(null);
    generateMenuQrDataUrl(menuUrl, 360)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) toast.error("Gagal membuat QR Code.");
      });
    return () => {
      active = false;
    };
  }, [open, menuUrl, toast]);

  const handleDownloadPoster = async () => {
    setBusyAction("poster");
    try {
      const blob = await generateMenuQrPosterBlob({
        businessName,
        businessAddress,
        businessLogoUrl,
        menuUrl,
      });
      downloadBlob(blob, `qr-menu-${businessSlug}.png`);
      toast.success(
        "Poster QR diunduh!",
        "Siap dicetak dan diletakkan di meja kasir atau meja pelanggan."
      );
    } catch {
      toast.error("Gagal mengunduh poster QR.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPlain = async () => {
    setBusyAction("plain");
    try {
      const blob = await generateMenuQrPlainBlob(menuUrl);
      downloadBlob(blob, `qr-polos-${businessSlug}.png`);
      toast.success("QR polos diunduh!");
    } catch {
      toast.error("Gagal mengunduh gambar QR.");
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrintPoster = async () => {
    setBusyAction("print");
    try {
      const blob = await generateMenuQrPosterBlob({
        businessName,
        businessAddress,
        businessLogoUrl,
        menuUrl,
      });
      const objectUrl = URL.createObjectURL(blob);
      printMenuQrPoster(objectUrl, businessName);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 65000);
    } catch {
      toast.error("Gagal menyiapkan cetakan QR.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(menuUrl);
      toast.success("Link katalog disalin!");
    } catch {
      toast.error("Gagal menyalin link otomatis.");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="QR / Barcode Katalog Menu"
      subtitle="Pelanggan cukup scan dari kamera HP untuk melihat menu & langsung memesan."
      size="md"
    >
      <div className="space-y-4">
        {/* Mini Poster Preview */}
        <div className="mx-auto max-w-xs overflow-hidden rounded-3xl border border-slate-200 bg-white text-center shadow-card">
          <div className="bg-gradient-to-br from-navy-950 to-navy-800 px-5 py-4 text-white">
            {businessLogoUrl ? (
              <div className="mx-auto mb-2 h-11 w-11 overflow-hidden rounded-xl border border-white/20 bg-white p-1">
                <img
                  src={businessLogoUrl}
                  alt={businessName}
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-accent-400">
                <Store className="h-5 w-5" />
              </div>
            )}
            <p className="truncate text-base font-extrabold">{businessName}</p>
            {businessAddress && (
              <p className="truncate text-[11px] text-navy-200">
                {businessAddress}
              </p>
            )}
          </div>
          <div className="h-1 bg-accent-500" />

          <div className="space-y-3 p-5">
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wide text-accent-700 ring-1 ring-inset ring-accent-200">
              <QrCode className="h-3 w-3" />
              Scan Untuk Lihat Menu &amp; Pesan
            </span>

            <div className="mx-auto flex h-48 w-48 items-center justify-center rounded-2xl border-2 border-navy-900 bg-white p-2">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Menu ${businessName}`}
                  className="h-full w-full object-contain"
                />
              ) : (
                <Loader2 className="h-7 w-7 animate-spin text-accent-500" />
              )}
            </div>

            <p className="truncate font-mono text-[11px] text-slate-500">
              {menuUrl}
            </p>
          </div>
        </div>

        {/* Download & Print Buttons */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleDownloadPoster}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
          >
            {busyAction === "poster" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Unduh Poster QR (Siap Cetak)
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleDownloadPlain}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-navy-200 bg-white px-3 py-2.5 text-xs font-bold text-navy-900 transition hover:bg-navy-50 disabled:opacity-60"
            >
              {busyAction === "plain" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Unduh QR Polos
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handlePrintPoster}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy-900 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-navy-800 disabled:opacity-60"
            >
              {busyAction === "print" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5" />
              )}
              Cetak QR
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyUrl}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <Copy className="h-3.5 w-3.5" />
            Salin Link Katalog
          </button>
        </div>
      </div>
    </Modal>
  );
}
