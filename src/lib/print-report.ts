import type {
  Expense,
  PaymentMethod,
  Tenant,
  TransactionRecord,
} from "@/types/database";
import { formatDateID, formatDateTimeID, formatRupiah } from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { formatPhoneDisplay } from "@/lib/whatsapp";

export interface ReportDailyRow {
  dateKey: string;
  label: string;
  omzet: number;
  modal: number;
  biaya: number;
  pajak: number;
  laba: number;
}

export interface PrintableReportPayload {
  tenant: Tenant;
  startKey: string;
  endKey: string;
  metrics: {
    grossCollected: number;
    totalTax: number;
    netRevenue: number;
    totalCogs: number;
    totalExpenses: number;
    netProfit: number;
    txCount: number;
    byPayment: Record<PaymentMethod, { count: number; total: number }>;
  };
  dailySeries: ReportDailyRow[];
  transactions: TransactionRecord[];
  expenses: Expense[];
}

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildReportPdfHtml(payload: PrintableReportPayload): string {
  const { tenant, startKey, endKey, metrics, dailySeries, transactions, expenses } =
    payload;
  const printedAt = formatDateTimeID(new Date().toISOString());

  const paymentRows = (["cash", "qris", "transfer", "debit"] as PaymentMethod[])
    .map(
      (pm) => `
      <tr>
        <td>${escapeHtml(PAYMENT_METHOD_LABELS[pm])}</td>
        <td class="num center">${metrics.byPayment[pm].count} transaksi</td>
        <td class="num right bold">${escapeHtml(
          formatRupiah(metrics.byPayment[pm].total)
        )}</td>
      </tr>`
    )
    .join("");

  const dailyRowsHtml =
    dailySeries.length === 0
      ? `<tr><td colspan="6" class="empty">Belum ada data harian pada periode ini.</td></tr>`
      : dailySeries
          .map(
            (r) => `
        <tr>
          <td>${escapeHtml(formatDateID(r.dateKey))}</td>
          <td class="num right">${escapeHtml(formatRupiah(r.omzet))}</td>
          <td class="num right">${escapeHtml(formatRupiah(r.modal))}</td>
          <td class="num right">${escapeHtml(formatRupiah(r.biaya))}</td>
          <td class="num right">${escapeHtml(formatRupiah(r.pajak))}</td>
          <td class="num right bold ${
            r.laba >= 0 ? "text-navy" : "text-rose"
          }">${escapeHtml(formatRupiah(r.laba))}</td>
        </tr>`
          )
          .join("");

  const txRowsHtml =
    transactions.length === 0
      ? `<tr><td colspan="6" class="empty">Belum ada transaksi pada periode ini.</td></tr>`
      : transactions
          .slice(0, 100)
          .map(
            (tx) => `
        <tr>
          <td>
            <div class="bold">${escapeHtml(tx.invoice_number)}</div>
            <div class="muted">${escapeHtml(formatDateTimeID(tx.created_at))}</div>
          </td>
          <td>${escapeHtml(tx.customer_name_snapshot || "Umum")}</td>
          <td>${escapeHtml(PAYMENT_METHOD_LABELS[tx.payment_method])}</td>
          <td class="num right">${
            tx.tax_amount > 0 ? escapeHtml(formatRupiah(tx.tax_amount)) : "-"
          }</td>
          <td class="num right">${escapeHtml(formatRupiah(tx.total_cogs))}</td>
          <td class="num right bold">${escapeHtml(
            formatRupiah(tx.total_amount)
          )}</td>
        </tr>`
          )
          .join("");

  const txNote =
    transactions.length > 100
      ? `<p class="muted note">Menampilkan 100 transaksi terbaru dari total ${transactions.length} transaksi. Untuk seluruh data lengkap, gunakan ekspor CSV Transaksi.</p>`
      : "";

  const expenseRowsHtml =
    expenses.length === 0
      ? ""
      : `
      <section class="section">
        <h2 class="sec-title">Rincian Biaya Operasional (${expenses.length})</h2>
        <table>
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Kategori</th>
              <th>Keterangan</th>
              <th class="right">Nominal</th>
            </tr>
          </thead>
          <tbody>
            ${expenses
              .slice(0, 50)
              .map(
                (ex) => `
              <tr>
                <td class="num">${escapeHtml(formatDateID(ex.expense_date))}</td>
                <td>${escapeHtml(ex.category)}</td>
                <td>${escapeHtml(ex.title)}</td>
                <td class="num right bold text-rose">${escapeHtml(
                  formatRupiah(ex.amount)
                )}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </section>`;

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Laporan Keuangan — ${escapeHtml(tenant.name)} (${escapeHtml(
    startKey
  )} s/d ${escapeHtml(endKey)})</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      font-size: 10.5px;
      line-height: 1.45;
      color: #0B1730;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .num { font-variant-numeric: tabular-nums; }
    .right { text-align: right; }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .muted { color: #64748B; font-size: 9.5px; }
    .text-navy { color: #0B1730; }
    .text-rose { color: #BE123C; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 3px solid #0B1730;
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .logo {
      width: 44px;
      height: 44px;
      object-fit: contain;
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      padding: 3px;
    }
    .biz-name { font-size: 16px; font-weight: 800; color: #0B1730; }
    .report-title { font-size: 15px; font-weight: 800; color: #EA580C; text-align: right; }
    .period-pill {
      display: inline-block;
      margin-top: 4px;
      padding: 3px 9px;
      border-radius: 999px;
      background: #FFF7ED;
      border: 1px solid #FED7AA;
      color: #C2410C;
      font-size: 9.5px;
      font-weight: 700;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 12px;
    }
    .kpi {
      border: 1px solid #CBD5E1;
      border-radius: 10px;
      padding: 9px 10px;
      background: #F8FAFC;
    }
    .kpi.profit {
      background: #0B1730;
      border-color: #0B1730;
      color: #FFFFFF;
    }
    .kpi-label { font-size: 9px; font-weight: 700; text-transform: uppercase; color: #64748B; }
    .kpi.profit .kpi-label { color: #FB923C; }
    .kpi-val { font-size: 13px; font-weight: 800; margin-top: 4px; }
    .kpi-sub { font-size: 8.5px; color: #64748B; margin-top: 2px; }
    .kpi.profit .kpi-sub { color: #CBD5E1; }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1.6fr;
      gap: 10px;
      margin-bottom: 14px;
    }
    .box {
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      padding: 10px 12px;
    }
    .tax-box {
      border-color: #FED7AA;
      background: #FFF7ED;
    }
    .sec-title {
      font-size: 11px;
      font-weight: 800;
      color: #0B1730;
      margin: 0 0 6px 0;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    .section { margin-bottom: 14px; break-inside: avoid-page; }
    table { width: 100%; border-collapse: collapse; }
    th, td {
      padding: 5px 6px;
      border-bottom: 1px solid #E2E8F0;
      vertical-align: top;
    }
    th {
      background: #F1F5F9;
      color: #334155;
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      text-align: left;
    }
    th.right { text-align: right; }
    tr:last-child td { border-bottom: none; }
    .empty { text-align: center; color: #64748B; padding: 12px; }
    .note { margin-top: 5px; }
    .footer {
      margin-top: 16px;
      padding-top: 8px;
      border-top: 1px dashed #CBD5E1;
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: #64748B;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      ${
        tenant.logo_url
          ? `<img src="${escapeHtml(tenant.logo_url)}" alt="${escapeHtml(
              tenant.name
            )}" class="logo" />`
          : ""
      }
      <div>
        <div class="biz-name">${escapeHtml(tenant.name)}</div>
        ${
          tenant.address
            ? `<div class="muted">${escapeHtml(tenant.address)}</div>`
            : ""
        }
        ${
          tenant.phone
            ? `<div class="muted">WA: ${escapeHtml(
                formatPhoneDisplay(tenant.phone)
              )}</div>`
            : ""
        }
      </div>
    </div>
    <div class="right">
      <div class="report-title">LAPORAN KEUANGAN</div>
      <div class="period-pill">${escapeHtml(formatDateID(startKey))} s/d ${escapeHtml(
    formatDateID(endKey)
  )}</div>
      <div class="muted" style="margin-top:4px;">Total ${
        metrics.txCount
      } transaksi lunas</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Omzet Bersih</div>
      <div class="kpi-val num">${escapeHtml(formatRupiah(metrics.netRevenue))}</div>
      <div class="kpi-sub num">Bruto ${escapeHtml(
        formatRupiah(metrics.grossCollected)
      )}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">HPP / Modal Barang</div>
      <div class="kpi-val num">${escapeHtml(formatRupiah(metrics.totalCogs))}</div>
      <div class="kpi-sub">Modal produk terjual</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Biaya Operasional</div>
      <div class="kpi-val num text-rose">${escapeHtml(
        formatRupiah(metrics.totalExpenses)
      )}</div>
      <div class="kpi-sub">${expenses.length} catatan biaya</div>
    </div>
    <div class="kpi profit">
      <div class="kpi-label">Laba Bersih</div>
      <div class="kpi-val num">${escapeHtml(formatRupiah(metrics.netProfit))}</div>
      <div class="kpi-sub">Omzet − HPP − Biaya</div>
    </div>
  </div>

  <div class="two-col">
    <div class="box tax-box">
      <h2 class="sec-title">Rekap Pajak Terkumpul</h2>
      <div class="kpi-val num" style="color:#9A3412;">${escapeHtml(
        formatRupiah(metrics.totalTax)
      )}</div>
      <p class="muted" style="margin:6px 0 0 0;color:#7C2D12;">
        Pengaturan saat ini: ${
          tenant.tax_enabled
            ? `${escapeHtml(tenant.tax_name)} ${tenant.tax_rate}% (${
                tenant.tax_mode === "inclusive"
                  ? "sudah termasuk"
                  : "belum termasuk"
              })`
            : "Pajak nonaktif"
        }.
      </p>
    </div>

    <div class="box">
      <h2 class="sec-title">Pembagian Metode Pembayaran</h2>
      <table>
        <tbody>
          ${paymentRows}
        </tbody>
      </table>
    </div>
  </div>

  <section class="section">
    <h2 class="sec-title">Ringkasan Harian</h2>
    <table>
      <thead>
        <tr>
          <th>Tanggal</th>
          <th class="right">Omzet Bersih</th>
          <th class="right">HPP / Modal</th>
          <th class="right">Biaya Ops</th>
          <th class="right">Pajak</th>
          <th class="right">Laba Bersih</th>
        </tr>
      </thead>
      <tbody>
        ${dailyRowsHtml}
      </tbody>
    </table>
  </section>

  ${expenseRowsHtml}

  <section class="section">
    <h2 class="sec-title">Daftar Transaksi (${transactions.length})</h2>
    <table>
      <thead>
        <tr>
          <th>No. Nota &amp; Waktu</th>
          <th>Pelanggan</th>
          <th>Metode</th>
          <th class="right">Pajak</th>
          <th class="right">HPP</th>
          <th class="right">Total</th>
        </tr>
      </thead>
      <tbody>
        ${txRowsHtml}
      </tbody>
    </table>
    ${txNote}
  </section>

  <div class="footer">
    <span>Dicetak melalui LavePOS</span>
    <span>Tanggal cetak: ${escapeHtml(printedAt)}</span>
  </div>
</body>
</html>`;
}

export function printFinancialReportPdf(
  payload: PrintableReportPayload
): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const html = buildReportPdfHtml(payload);
  const existing = document.getElementById("lavepos-report-print-frame");
  if (existing) existing.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "lavepos-report-print-frame";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";

  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    const win = iframe.contentWindow;
    if (!win) {
      iframe.remove();
      return;
    }
    const cleanup = () => {
      window.setTimeout(() => {
        iframe.remove();
      }, 1500);
    };
    win.addEventListener("afterprint", cleanup, { once: true });
    win.focus();
    win.print();
    window.setTimeout(cleanup, 60000);
  };

  const imgs = Array.from(doc.images || []);
  if (imgs.length === 0) {
    window.setTimeout(triggerPrint, 120);
  } else {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.setTimeout(triggerPrint, 120);
    };
    Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) return resolve();
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          })
      )
    ).then(done);
    window.setTimeout(done, 1500);
  }

  return true;
}
