import type {
  PaymentMethod,
  ReceiptItemPayload,
  TaxMode,
} from "@/types/database";
import { formatDateTimeID, formatRupiah } from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { formatPhoneDisplay } from "@/lib/whatsapp";

export type PrintPaperSize = "thermal58" | "thermal80" | "a4";

export interface PrintableReceiptData {
  businessName: string;
  businessPhone?: string | null;
  businessAddress?: string | null;
  businessLogoUrl?: string | null;
  receiptFooter?: string | null;
  invoiceNumber: string;
  status?: "paid" | "void";
  createdAt: string;
  cashierName?: string | null;
  customerName?: string | null;
  paymentMethod: PaymentMethod;
  items: ReceiptItemPayload[];
  subtotal: number;
  discountAmount: number;
  taxEnabled: boolean;
  taxName: string;
  taxRate: number;
  taxMode: TaxMode;
  taxAmount: number;
  totalAmount: number;
  cashReceived: number;
  changeAmount: number;
}

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildThermalHtml(
  data: PrintableReceiptData,
  widthMm: 58 | 80
): string {
  const fontSize = widthMm === 58 ? "10px" : "11.5px";
  const titleSize = widthMm === 58 ? "13px" : "15px";
  const padX = widthMm === 58 ? "2mm" : "3.5mm";

  const itemsHtml = data.items
    .map(
      (item) => `
      <div class="item">
        <div class="item-name">${escapeHtml(item.name)}</div>
        <div class="row item-sub">
          <span>${item.qty} x ${escapeHtml(formatRupiah(item.unit_price))}</span>
          <span class="num">${escapeHtml(formatRupiah(item.line_total))}</span>
        </div>
      </div>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Nota ${escapeHtml(data.invoiceNumber)}</title>
  <style>
    @page {
      size: ${widthMm}mm auto;
      margin: 0;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: "Courier New", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: ${fontSize};
      line-height: 1.35;
      width: ${widthMm}mm;
    }
    .wrap {
      width: ${widthMm}mm;
      padding: 4mm ${padX} 6mm ${padX};
    }
    .center { text-align: center; }
    .logo {
      display: block;
      max-height: ${widthMm === 58 ? "14mm" : "16mm"};
      max-width: ${widthMm === 58 ? "28mm" : "34mm"};
      margin: 0 auto 2mm auto;
      object-fit: contain;
    }
    .store-name {
      font-size: ${titleSize};
      font-weight: 800;
      letter-spacing: 0.2px;
      margin: 0;
    }
    .muted { font-size: 0.9em; margin: 1px 0; }
    .divider {
      border-top: 1px dashed #000;
      margin: 2.5mm 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 4px;
    }
    .num {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .item { margin-bottom: 1.8mm; }
    .item-name { font-weight: 700; word-break: break-word; }
    .item-sub { font-size: 0.92em; }
    .total-row {
      font-size: 1.15em;
      font-weight: 800;
      margin: 1.5mm 0;
    }
    .footer {
      margin-top: 3mm;
      font-size: 0.88em;
      text-align: center;
      line-height: 1.4;
    }
    .badge {
      display: inline-block;
      margin-top: 1.5mm;
      padding: 1px 6px;
      border: 1px solid #000;
      font-size: 0.85em;
      font-weight: 700;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="center">
      ${data.businessLogoUrl ? `<img class="logo" src="${escapeHtml(data.businessLogoUrl)}" alt="" />` : ""}
      <p class="store-name">${escapeHtml(data.businessName)}</p>
      ${data.businessAddress ? `<p class="muted">${escapeHtml(data.businessAddress)}</p>` : ""}
      ${data.businessPhone ? `<p class="muted">WA: ${escapeHtml(formatPhoneDisplay(data.businessPhone))}</p>` : ""}
      <div class="badge">${data.status === "void" ? "DIBATALKAN" : "LUNAS"}</div>
    </div>

    <div class="divider"></div>
    <div class="row"><span>Nota</span><span class="num">${escapeHtml(data.invoiceNumber)}</span></div>
    <div class="row"><span>Tgl</span><span class="num">${escapeHtml(formatDateTimeID(data.createdAt))}</span></div>
    ${data.cashierName ? `<div class="row"><span>Kasir</span><span class="num">${escapeHtml(data.cashierName)}</span></div>` : ""}
    ${data.customerName ? `<div class="row"><span>Pelanggan</span><span class="num">${escapeHtml(data.customerName)}</span></div>` : ""}

    <div class="divider"></div>
    ${itemsHtml}
    <div class="divider"></div>

    <div class="row"><span>Subtotal</span><span class="num">${escapeHtml(formatRupiah(data.subtotal))}</span></div>
    ${data.discountAmount > 0 ? `<div class="row"><span>Diskon</span><span class="num">-${escapeHtml(formatRupiah(data.discountAmount))}</span></div>` : ""}
    ${data.taxEnabled && data.taxAmount > 0 ? `<div class="row"><span>${escapeHtml(data.taxName)} ${data.taxRate}%${data.taxMode === "inclusive" ? " (incl)" : ""}</span><span class="num">${escapeHtml(formatRupiah(data.taxAmount))}</span></div>` : ""}

    <div class="divider"></div>
    <div class="row total-row"><span>TOTAL</span><span class="num">${escapeHtml(formatRupiah(data.totalAmount))}</span></div>
    <div class="row"><span>Bayar (${escapeHtml(PAYMENT_METHOD_LABELS[data.paymentMethod])})</span><span class="num">${escapeHtml(formatRupiah(data.cashReceived))}</span></div>
    ${data.paymentMethod === "cash" ? `<div class="row"><span>Kembali</span><span class="num">${escapeHtml(formatRupiah(data.changeAmount))}</span></div>` : ""}

    <div class="divider"></div>
    <div class="footer">
      <div>${escapeHtml(data.receiptFooter || "Terima kasih sudah berbelanja!")}</div>
      <div style="margin-top:2mm;font-size:0.85em;">Dicetak dengan LavePOS</div>
    </div>
  </div>
</body>
</html>`;
}

function buildA4Html(data: PrintableReceiptData): string {
  const rowsHtml = data.items
    .map(
      (item, idx) => `
      <tr>
        <td class="idx">${idx + 1}</td>
        <td class="name">${escapeHtml(item.name)}${item.sku ? `<div class="sku">${escapeHtml(item.sku)}</div>` : ""}</td>
        <td class="center num">${item.qty}</td>
        <td class="right num">${escapeHtml(formatRupiah(item.unit_price))}</td>
        <td class="right num bold">${escapeHtml(formatRupiah(item.line_total))}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Nota ${escapeHtml(data.invoiceNumber)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 14mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #0B1730;
      font-family: "Plus Jakarta Sans", Inter, "Segoe UI", Arial, sans-serif;
      font-size: 13px;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: 182mm;
      margin: 0 auto;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 3px solid #0B1730;
      padding-bottom: 16px;
      margin-bottom: 20px;
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .logo {
      width: 56px;
      height: 56px;
      object-fit: contain;
      border-radius: 12px;
      border: 1px solid #E2E8F0;
      padding: 4px;
    }
    .store-name { font-size: 22px; font-weight: 800; color: #0B1730; margin: 0; }
    .store-meta { font-size: 12px; color: #475569; margin: 2px 0 0 0; }
    .inv-box { text-align: right; }
    .inv-label { font-size: 11px; font-weight: 700; letter-spacing: 1px; color: #EA580C; text-transform: uppercase; }
    .inv-num { font-size: 18px; font-weight: 800; color: #0B1730; margin: 2px 0; }
    .status {
      display: inline-block;
      margin-top: 4px;
      padding: 3px 10px;
      border-radius: 999px;
      background: #FFF7ED;
      border: 1px solid #FDBA74;
      color: #C2410C;
      font-size: 11px;
      font-weight: 700;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      background: #F4F6FA;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 12px 16px;
      margin-bottom: 20px;
      font-size: 12px;
    }
    .meta-title { font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; color: #64748B; font-weight: 700; }
    .meta-val { font-weight: 700; color: #0B1730; margin-top: 2px; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 20px;
    }
    thead th {
      background: #0B1730;
      color: #FFFFFF;
      padding: 10px 12px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      text-align: left;
    }
    tbody td {
      padding: 10px 12px;
      border-bottom: 1px solid #E2E8F0;
      vertical-align: top;
    }
    tbody tr:nth-child(even) td { background: #FAFBFD; }
    .idx { width: 36px; color: #64748B; }
    .sku { font-size: 11px; color: #64748B; }
    .center { text-align: center; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bold { font-weight: 700; }
    .summary-wrap {
      display: flex;
      justify-content: flex-end;
    }
    .summary {
      width: 280px;
      font-size: 13px;
    }
    .s-row {
      display: flex;
      justify-content: space-between;
      padding: 5px 0;
      color: #334155;
    }
    .s-total {
      display: flex;
      justify-content: space-between;
      padding: 10px 12px;
      margin: 8px 0;
      border-radius: 10px;
      background: #0B1730;
      color: #FFFFFF;
      font-size: 16px;
      font-weight: 800;
    }
    .s-total .num { color: #FDBA74; }
    .footer {
      margin-top: 32px;
      padding-top: 14px;
      border-top: 1px dashed #CBD5E1;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      font-size: 12px;
      color: #64748B;
    }
    .footer-note { max-width: 70%; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="brand">
        ${data.businessLogoUrl ? `<img class="logo" src="${escapeHtml(data.businessLogoUrl)}" alt="" />` : ""}
        <div>
          <h1 class="store-name">${escapeHtml(data.businessName)}</h1>
          ${data.businessAddress ? `<p class="store-meta">${escapeHtml(data.businessAddress)}</p>` : ""}
          ${data.businessPhone ? `<p class="store-meta">WhatsApp: ${escapeHtml(formatPhoneDisplay(data.businessPhone))}</p>` : ""}
        </div>
      </div>
      <div class="inv-box">
        <div class="inv-label">Nota Pembayaran</div>
        <div class="inv-num">${escapeHtml(data.invoiceNumber)}</div>
        <div class="status">${data.status === "void" ? "DIBATALKAN" : "LUNAS"}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div>
        <div class="meta-title">Tanggal Transaksi</div>
        <div class="meta-val num">${escapeHtml(formatDateTimeID(data.createdAt))}</div>
      </div>
      <div>
        <div class="meta-title">Pelanggan</div>
        <div class="meta-val">${escapeHtml(data.customerName || "Pelanggan Umum")}</div>
      </div>
      <div>
        <div class="meta-title">Kasir / Metode</div>
        <div class="meta-val">${escapeHtml(data.cashierName || "-")} &middot; ${escapeHtml(PAYMENT_METHOD_LABELS[data.paymentMethod])}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="idx">#</th>
          <th>Produk / Layanan</th>
          <th class="center">Qty</th>
          <th class="right">Harga Satuan</th>
          <th class="right">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-wrap">
      <div class="summary">
        <div class="s-row"><span>Subtotal</span><span class="num">${escapeHtml(formatRupiah(data.subtotal))}</span></div>
        ${data.discountAmount > 0 ? `<div class="s-row" style="color:#E11D48;"><span>Diskon</span><span class="num">-${escapeHtml(formatRupiah(data.discountAmount))}</span></div>` : ""}
        ${data.taxEnabled && data.taxAmount > 0 ? `<div class="s-row"><span>${escapeHtml(data.taxName)} ${data.taxRate}%${data.taxMode === "inclusive" ? " (termasuk)" : ""}</span><span class="num">${escapeHtml(formatRupiah(data.taxAmount))}</span></div>` : ""}
        <div class="s-total"><span>TOTAL</span><span class="num">${escapeHtml(formatRupiah(data.totalAmount))}</span></div>
        <div class="s-row"><span>Dibayar (${escapeHtml(PAYMENT_METHOD_LABELS[data.paymentMethod])})</span><span class="num bold">${escapeHtml(formatRupiah(data.cashReceived))}</span></div>
        ${data.paymentMethod === "cash" ? `<div class="s-row"><span>Kembalian</span><span class="num bold" style="color:#0B1730;">${escapeHtml(formatRupiah(data.changeAmount))}</span></div>` : ""}
      </div>
    </div>

    <div class="footer">
      <div class="footer-note">${escapeHtml(data.receiptFooter || "Terima kasih sudah berbelanja! Simpan nota ini sebagai bukti pembayaran.")}</div>
      <div style="font-weight:700;color:#0B1730;">Lave<span style="color:#F97316;">POS</span></div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Mencetak nota langsung dari halaman saat ini menggunakan iframe tersembunyi
 * (tanpa membuka tab atau jendela browser baru).
 */
export function printReceiptInPlace(
  data: PrintableReceiptData,
  paperSize: PrintPaperSize
): void {
  const html =
    paperSize === "a4"
      ? buildA4Html(data)
      : buildThermalHtml(data, paperSize === "thermal58" ? 58 : 80);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };

  // Tunggu logo (jika ada) selesai dimuat agar tidak hilang saat cetak
  const imgs = Array.from(doc.querySelectorAll("img"));
  if (imgs.length === 0) {
    window.setTimeout(triggerPrint, 80);
  } else {
    let done = 0;
    const check = () => {
      done += 1;
      if (done >= imgs.length) triggerPrint();
    };
    imgs.forEach((img) => {
      if (img.complete) check();
      else {
        img.addEventListener("load", check, { once: true });
        img.addEventListener("error", check, { once: true });
      }
    });
    window.setTimeout(triggerPrint, 1200);
  }
}
