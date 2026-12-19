import Link from "next/link";
import { CheckCircle2, FileX2, Store } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import type { PublicReceipt } from "@/types/database";
import { formatDateTimeID, formatRupiah } from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { formatPhoneDisplay } from "@/lib/whatsapp";
import { ReceiptActions } from "@/components/receipt/ReceiptActions";

export const dynamic = "force-dynamic";

export default async function PublicReceiptPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  let receipt: PublicReceipt | null = null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_public_receipt", {
      p_token: token,
    });
    if (!error && data) {
      receipt = data as PublicReceipt;
    }
  } catch {
    receipt = null;
  }

  if (!receipt) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200/80 bg-white p-8 text-center shadow-card">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <FileX2 className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-lg font-extrabold text-slate-900">
            Nota Tidak Ditemukan
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Pastikan tautan nota digital sudah benar dan lengkap.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center justify-center rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-md">
        <article className="print-receipt rounded-3xl border border-slate-200/80 bg-white p-6 shadow-card sm:p-7">
          {/* Header Toko */}
          <div className="-mx-6 -mt-6 mb-5 rounded-t-3xl bg-navy-900 px-6 py-6 text-center text-white sm:-mx-7 sm:-mt-7 sm:px-7">
            <div className="mx-auto flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-sm">
              <img
                src={receipt.business.logo_url || "/lavepos-icon.png"}
                alt={receipt.business.name}
                className="h-full w-full object-contain"
              />
            </div>
            <h1 className="mt-3 text-xl font-extrabold tracking-tight text-white">
              {receipt.business.name}
            </h1>
            {receipt.business.address && (
              <p className="mt-0.5 text-xs text-navy-200">
                {receipt.business.address}
              </p>
            )}
            {receipt.business.phone && (
              <p className="mt-0.5 text-xs font-medium tabular-nums text-navy-200">
                WA: {formatPhoneDisplay(receipt.business.phone)}
              </p>
            )}

            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-accent-500/20 px-3 py-1 text-xs font-bold text-accent-300 ring-1 ring-inset ring-accent-400/30">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {receipt.status === "paid" ? "LUNAS" : "DIBATALKAN"}
            </div>
          </div>

          {/* Meta Transaksi */}
          <div className="mt-5 space-y-1.5 border-y border-dashed border-slate-200 py-4 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">No. Nota</span>
              <span className="font-bold text-slate-900">
                {receipt.invoice_number}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Tanggal</span>
              <span className="font-medium tabular-nums text-slate-700">
                {formatDateTimeID(receipt.created_at)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Kasir</span>
              <span className="font-medium text-slate-700">
                {receipt.cashier_name}
              </span>
            </div>
            {receipt.customer_name && (
              <div className="flex justify-between">
                <span className="text-slate-500">Pelanggan</span>
                <span className="font-semibold text-slate-900">
                  {receipt.customer_name}
                </span>
              </div>
            )}
          </div>

          {/* Itemized List */}
          <div className="space-y-3 border-b border-dashed border-slate-200 py-4">
            {receipt.items.map((item, idx) => (
              <div
                key={`${item.name}-${idx}`}
                className="flex items-start justify-between gap-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{item.name}</p>
                  <p className="text-xs tabular-nums text-slate-500">
                    {item.qty} × {formatRupiah(item.unit_price)}
                  </p>
                </div>
                <span className="shrink-0 font-bold tabular-nums text-slate-900">
                  {formatRupiah(item.line_total)}
                </span>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="space-y-1.5 pt-4 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-medium tabular-nums">
                {formatRupiah(receipt.subtotal)}
              </span>
            </div>

            {receipt.discount_amount > 0 && (
              <div className="flex justify-between text-rose-600">
                <span>Diskon</span>
                <span className="font-medium tabular-nums">
                  -{formatRupiah(receipt.discount_amount)}
                </span>
              </div>
            )}

            {receipt.tax_enabled && receipt.tax_amount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>
                  {receipt.tax_name} {receipt.tax_rate}%{" "}
                  {receipt.tax_mode === "inclusive" ? "(termasuk)" : ""}
                </span>
                <span className="font-medium tabular-nums">
                  {formatRupiah(receipt.tax_amount)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 text-lg font-extrabold text-navy-900">
              <span>TOTAL</span>
              <span className="tabular-nums text-accent-600">
                {formatRupiah(receipt.total_amount)}
              </span>
            </div>

            <div className="flex justify-between pt-1 text-xs text-slate-500">
              <span>Bayar ({PAYMENT_METHOD_LABELS[receipt.payment_method]})</span>
              <span className="font-semibold tabular-nums text-slate-700">
                {formatRupiah(receipt.cash_received)}
              </span>
            </div>

            {receipt.payment_method === "cash" && (
              <div className="flex justify-between text-xs text-slate-500">
                <span>Kembalian</span>
                <span className="font-bold tabular-nums text-emerald-700">
                  {formatRupiah(receipt.change_amount)}
                </span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="mt-6 border-t border-dashed border-slate-200 pt-4 text-center">
            <p className="text-xs leading-relaxed text-slate-500">
              {receipt.business.receipt_footer}
            </p>
            <p className="mt-3 text-[11px] font-semibold text-slate-400">
              Nota digital oleh <span className="font-bold text-navy-900">Lave<span className="text-accent-500">POS</span></span>
            </p>
          </div>
        </article>

        <ReceiptActions receipt={receipt} />
      </div>
    </div>
  );
}
