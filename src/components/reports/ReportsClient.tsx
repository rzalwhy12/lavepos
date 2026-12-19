"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  Printer,
  ReceiptText,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  Expense,
  PaymentMethod,
  Tenant,
  TransactionRecord,
} from "@/types/database";
import {
  buildCsv,
  downloadCsv,
  formatDateTimeID,
  formatRupiah,
  formatShortDateID,
  toLocalDateInput,
} from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { printFinancialReportPdf } from "@/lib/print-report";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";

type DatePreset = "today" | "7d" | "30d" | "90d" | "custom";

function toJakartaDateKey(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function ReportsClient({
  tenant,
  transactions,
  expenses,
}: {
  tenant: Tenant;
  transactions: TransactionRecord[];
  expenses: Expense[];
}) {
  const todayKey = toLocalDateInput();
  const [preset, setPreset] = useState<DatePreset>("30d");
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toLocalDateInput(d);
  });
  const [customEnd, setCustomEnd] = useState(todayKey);

  const { startKey, endKey } = useMemo(() => {
    if (preset === "custom") {
      return {
        startKey: customStart <= customEnd ? customStart : customEnd,
        endKey: customEnd >= customStart ? customEnd : customStart,
      };
    }
    const end = new Date();
    const start = new Date();
    if (preset === "today") {
      // same day
    } else if (preset === "7d") {
      start.setDate(end.getDate() - 6);
    } else if (preset === "30d") {
      start.setDate(end.getDate() - 29);
    } else {
      start.setDate(end.getDate() - 89);
    }
    return {
      startKey: toLocalDateInput(start),
      endKey: toLocalDateInput(end),
    };
  }, [preset, customStart, customEnd]);

  const filteredTx = useMemo(
    () =>
      transactions.filter((tx) => {
        const key = toJakartaDateKey(tx.created_at);
        return key >= startKey && key <= endKey;
      }),
    [transactions, startKey, endKey]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (ex) => ex.expense_date >= startKey && ex.expense_date <= endKey
      ),
    [expenses, startKey, endKey]
  );

  const metrics = useMemo(() => {
    const grossCollected = filteredTx.reduce(
      (s, t) => s + Number(t.total_amount || 0),
      0
    );
    const totalTax = filteredTx.reduce(
      (s, t) => s + Number(t.tax_amount || 0),
      0
    );
    // Omzet bersih di luar pajak titipan (berlaku untuk exclusive maupun inclusive)
    const netRevenue = grossCollected - totalTax;
    const totalCogs = filteredTx.reduce(
      (s, t) => s + Number(t.total_cogs || 0),
      0
    );
    const totalExpenses = filteredExpenses.reduce(
      (s, e) => s + Number(e.amount || 0),
      0
    );
    const netProfit = netRevenue - totalCogs - totalExpenses;

    const byPayment: Record<PaymentMethod, { count: number; total: number }> = {
      cash: { count: 0, total: 0 },
      qris: { count: 0, total: 0 },
      transfer: { count: 0, total: 0 },
      debit: { count: 0, total: 0 },
    };

    for (const tx of filteredTx) {
      byPayment[tx.payment_method].count += 1;
      byPayment[tx.payment_method].total += Number(tx.total_amount || 0);
    }

    return {
      grossCollected,
      totalTax,
      netRevenue,
      totalCogs,
      totalExpenses,
      netProfit,
      txCount: filteredTx.length,
      byPayment,
    };
  }, [filteredTx, filteredExpenses]);

  const dailySeries = useMemo(() => {
    const map = new Map<
      string,
      {
        dateKey: string;
        label: string;
        omzet: number;
        modal: number;
        biaya: number;
        pajak: number;
        laba: number;
      }
    >();

    // Seed continuous days for short ranges (up to 31 days)
    const startDate = new Date(`${startKey}T00:00:00`);
    const endDate = new Date(`${endKey}T00:00:00`);
    const dayDiff = Math.round(
      (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (dayDiff >= 0 && dayDiff <= 31) {
      for (let i = 0; i <= dayDiff; i++) {
        const cur = new Date(startDate);
        cur.setDate(startDate.getDate() + i);
        const key = toLocalDateInput(cur);
        map.set(key, {
          dateKey: key,
          label: formatShortDateID(key),
          omzet: 0,
          modal: 0,
          biaya: 0,
          pajak: 0,
          laba: 0,
        });
      }
    }

    const ensure = (key: string) => {
      if (!map.has(key)) {
        map.set(key, {
          dateKey: key,
          label: formatShortDateID(key),
          omzet: 0,
          modal: 0,
          biaya: 0,
          pajak: 0,
          laba: 0,
        });
      }
      return map.get(key)!;
    };

    for (const tx of filteredTx) {
      const key = toJakartaDateKey(tx.created_at);
      const bucket = ensure(key);
      const net = Number(tx.total_amount || 0) - Number(tx.tax_amount || 0);
      bucket.omzet += net;
      bucket.modal += Number(tx.total_cogs || 0);
      bucket.pajak += Number(tx.tax_amount || 0);
    }

    for (const ex of filteredExpenses) {
      const bucket = ensure(ex.expense_date);
      bucket.biaya += Number(ex.amount || 0);
    }

    return Array.from(map.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .map((row) => ({
        ...row,
        laba: row.omzet - row.modal - row.biaya,
      }));
  }, [filteredTx, filteredExpenses, startKey, endKey]);

  const handleExportTransactions = () => {
    const headers = [
      "No. Nota",
      "Tanggal",
      "Pelanggan",
      "No. WA",
      "Metode Bayar",
      "Subtotal",
      "Diskon",
      "Nama Pajak",
      "Mode Pajak",
      "Nominal Pajak",
      "Total Bayar",
      "HPP/Modal",
      "Kasir",
    ];
    const rows = filteredTx.map((tx) => [
      tx.invoice_number,
      formatDateTimeID(tx.created_at),
      tx.customer_name_snapshot || "Umum",
      tx.customer_phone_snapshot || "",
      PAYMENT_METHOD_LABELS[tx.payment_method],
      tx.subtotal,
      tx.discount_amount,
      tx.tax_enabled_snapshot ? tx.tax_name_snapshot : "",
      tx.tax_enabled_snapshot ? tx.tax_mode_snapshot : "",
      tx.tax_amount,
      tx.total_amount,
      tx.total_cogs,
      tx.cashier_name_snapshot,
    ]);
    downloadCsv(
      `lavepos-transaksi-${startKey}-sd-${endKey}.csv`,
      buildCsv(headers, rows)
    );
  };

  const handleExportDailySummary = () => {
    const headers = [
      "Tanggal",
      "Omzet Bersih",
      "HPP/Modal",
      "Biaya Operasional",
      "Pajak Terkumpul",
      "Laba Bersih",
    ];
    const rows = dailySeries.map((r) => [
      r.dateKey,
      r.omzet,
      r.modal,
      r.biaya,
      r.pajak,
      r.laba,
    ]);
    downloadCsv(
      `lavepos-ringkasan-harian-${startKey}-sd-${endKey}.csv`,
      buildCsv(headers, rows)
    );
  };

  const handlePrintPdf = () => {
    printFinancialReportPdf({
      tenant,
      startKey,
      endKey,
      metrics,
      dailySeries,
      transactions: filteredTx,
      expenses: filteredExpenses,
    });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      {/* Header & Exports */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Laporan Keuangan
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Ringkasan omzet, modal barang, biaya harian, pajak terkumpul, dan untung bersih.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white shadow-soft hover:bg-navy-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak PDF
          </button>
          <button
            type="button"
            onClick={handleExportDailySummary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-soft hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            CSV Harian
          </button>
          <button
            type="button"
            onClick={handleExportTransactions}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-3.5 py-2 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
          >
            <Download className="h-3.5 w-3.5" />
            CSV Transaksi
          </button>
        </div>
      </div>

      {/* Period Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-soft">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "today", label: "Hari Ini" },
              { id: "7d", label: "7 Hari" },
              { id: "30d", label: "30 Hari" },
              { id: "90d", label: "90 Hari" },
              { id: "custom", label: "Pilih Tanggal" },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={cn(
                "rounded-xl px-3 py-1.5 text-xs font-bold transition",
                preset === p.id
                  ? "bg-navy-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-navy-50 hover:text-navy-800"
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === "custom" ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold tabular-nums"
            />
            <span className="text-slate-400">s/d</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold tabular-nums"
            />
          </div>
        ) : (
          <span className="text-xs font-medium tabular-nums text-slate-500">
            {startKey} s/d {endKey} ({metrics.txCount} transaksi)
          </span>
        )}
      </div>

      {/* 4 Primary Metric Cards + Tax Card */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">Omzet Bersih</p>
            <TrendingUp className="h-4 w-4 text-navy-600" />
          </div>
          <p className="mt-2 text-xl font-extrabold tabular-nums text-navy-900 sm:text-2xl">
            {formatRupiah(metrics.netRevenue)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
            Di luar pajak · Total masuk {formatRupiah(metrics.grossCollected)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">HPP / Modal Barang</p>
            <Wallet className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 text-xl font-extrabold tabular-nums text-slate-900 sm:text-2xl">
            {formatRupiah(metrics.totalCogs)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Total modal produk terjual
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">Biaya Operasional</p>
            <TrendingDown className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-2 text-xl font-extrabold tabular-nums text-rose-600 sm:text-2xl">
            {formatRupiah(metrics.totalExpenses)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {filteredExpenses.length} catatan pengeluaran
          </p>
        </div>

        <div
          className={cn(
            "rounded-2xl border p-5 shadow-card",
            metrics.netProfit >= 0
              ? "border-navy-800 bg-gradient-to-br from-navy-900 via-navy-800 to-navy-700 text-white"
              : "border-rose-200 bg-rose-50 text-rose-900"
          )}
        >
          <p
            className={cn(
              "text-xs font-semibold",
              metrics.netProfit >= 0 ? "text-accent-300" : "text-rose-700"
            )}
          >
            Laba Bersih
          </p>
          <p className="mt-2 text-xl font-extrabold tabular-nums sm:text-2xl">
            {formatRupiah(metrics.netProfit)}
          </p>
          <p
            className={cn(
              "mt-1 text-[11px]",
              metrics.netProfit >= 0 ? "text-navy-200" : "text-rose-600"
            )}
          >
            Omzet − HPP − Biaya Operasional
          </p>
        </div>
      </div>

      {/* Tax Summary + Payment Breakdown */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-accent-200/80 bg-accent-50/70 p-5 shadow-soft">
          <div className="flex items-center gap-2 text-accent-800">
            <ReceiptText className="h-5 w-5 text-accent-600" />
            <h2 className="text-sm font-bold">Rekap Pajak Terkumpul</h2>
          </div>
          <p className="mt-3 text-2xl font-extrabold tabular-nums text-accent-900">
            {formatRupiah(metrics.totalTax)}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-accent-800/80">
            Pengaturan saat ini:{" "}
            {tenant.tax_enabled
              ? `${tenant.tax_name} ${tenant.tax_rate}% (${
                  tenant.tax_mode === "inclusive"
                    ? "sudah termasuk"
                    : "belum termasuk"
                })`
              : "Pajak belum diaktifkan"}
            . Snapshot pajak tiap transaksi lama tetap tersimpan rapi.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft lg:col-span-2">
          <h2 className="text-sm font-bold text-slate-900">
            Pembagian Metode Pembayaran
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(["cash", "qris", "transfer", "debit"] as PaymentMethod[]).map(
              (pm) => (
                <div
                  key={pm}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-3"
                >
                  <p className="text-[11px] font-semibold text-slate-500">
                    {PAYMENT_METHOD_LABELS[pm]}
                  </p>
                  <p className="mt-1 text-sm font-extrabold tabular-nums text-slate-900">
                    {formatRupiah(metrics.byPayment[pm].total)}
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {metrics.byPayment[pm].count} transaksi
                  </p>
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {/* Daily Chart: Omzet Bersih vs Laba Bersih */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Grafik Harian: Omzet vs Laba Bersih
            </h2>
            <p className="text-xs text-slate-500">
              Pantau naik-turunnya penjualan dan keuntungan bersih harian.
            </p>
          </div>
        </div>

        {dailySeries.length === 0 ? (
          <div className="flex h-60 items-center justify-center text-sm text-slate-400">
            Belum ada data transaksi pada periode ini.
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={dailySeries}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#E2E8F0"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#64748B", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: "#64748B", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) =>
                    Math.abs(v) >= 1_000_000
                      ? `${(v / 1_000_000).toFixed(1)}jt`
                      : Math.abs(v) >= 1_000
                      ? `${Math.round(v / 1_000)}rb`
                      : String(v)
                  }
                />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    formatRupiah(value),
                    name === "omzet" ? "Omzet Bersih" : "Laba Bersih",
                  ]}
                  contentStyle={{
                    borderRadius: "12px",
                    border: "1px solid #E2E8F0",
                    boxShadow: "0 10px 25px -5px rgba(15,23,42,0.08)",
                    fontSize: "12px",
                  }}
                />
                <Legend
                  formatter={(value) =>
                    value === "omzet" ? "Omzet Bersih" : "Laba Bersih"
                  }
                  wrapperStyle={{ fontSize: "12px" }}
                />
                <Bar
                  dataKey="omzet"
                  fill="#162C54"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="laba"
                  fill="#F97316"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Recent Transactions Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Riwayat Transaksi ({filteredTx.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Nota</th>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3">Metode</th>
                <th className="px-4 py-3 text-right">Pajak</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTx.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-sm text-slate-500"
                  >
                    Belum ada transaksi pada rentang tanggal ini.
                  </td>
                </tr>
              ) : (
                filteredTx.slice(0, 50).map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">
                        {tx.invoice_number}
                      </p>
                      <p className="text-[11px] tabular-nums text-slate-400">
                        {formatDateTimeID(tx.created_at)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {tx.customer_name_snapshot || "Umum"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="slate">
                        {PAYMENT_METHOD_LABELS[tx.payment_method]}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums text-slate-500">
                      {tx.tax_amount > 0 ? formatRupiah(tx.tax_amount) : "-"}
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold tabular-nums text-navy-900">
                      {formatRupiah(tx.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/r/${tx.receipt_token}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Nota
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
