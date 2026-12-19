import { formatDateTimeID, formatRupiah } from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { formatPhoneDisplay } from "@/lib/whatsapp";
import type { PrintableReceiptData } from "@/lib/print-receipt";

function loadImageSafe(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 2000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Menghasilkan foto nota digital (PNG Blob) tajam beresolusi 2x menggunakan Canvas
 * dengan desain biru dongker, orange, dan putih LavePOS.
 */
export async function generateReceiptImageBlob(
  data: PrintableReceiptData
): Promise<Blob> {
  const scale = 2;
  const W = 440;
  const padX = 28;
  const contentW = W - padX * 2;
  const font = `"Plus Jakarta Sans", Inter, "Segoe UI", Arial, sans-serif`;

  const logoImg = data.businessLogoUrl
    ? await loadImageSafe(data.businessLogoUrl)
    : null;

  // Hitung tinggi dinamis dengan canvas sementara
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d")!;

  let headerH = 128;
  if (logoImg) headerH += 64;
  if (data.businessAddress) headerH += 20;
  if (data.businessPhone) headerH += 18;

  let metaH = 26 * 3;
  if (data.customerName) metaH += 24;

  mctx.font = `600 13px ${font}`;
  const itemLayouts = data.items.map((item) => {
    const lines = wrapText(mctx, item.name, contentW - 110);
    return { item, lines, h: Math.max(38, lines.length * 18 + 20) };
  });
  const itemsH = itemLayouts.reduce((sum, x) => sum + x.h + 6, 0);

  let totalsH = 28 + 46 + 26; // subtotal + total box + bayar
  if (data.discountAmount > 0) totalsH += 24;
  if (data.taxEnabled && data.taxAmount > 0) totalsH += 24;
  if (data.paymentMethod === "cash") totalsH += 24;

  mctx.font = `400 11.5px ${font}`;
  const footerLines = wrapText(
    mctx,
    data.receiptFooter ||
      "Terima kasih sudah berbelanja! Simpan nota ini sebagai bukti pembayaran.",
    contentW - 16
  );
  const footerH = footerLines.length * 17 + 56;

  const cardPadTop = 0;
  const outerPad = 18;
  const cardH =
    cardPadTop + headerH + 24 + metaH + 24 + itemsH + 24 + totalsH + 22 + footerH;
  const H = cardH + outerPad * 2;

  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);

  // Latar luar lembut
  ctx.fillStyle = "#F4F6FA";
  ctx.fillRect(0, 0, W, H);

  // Kartu putih nota
  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = W - outerPad * 2;

  ctx.save();
  ctx.shadowColor = "rgba(11, 23, 48, 0.12)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  roundRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.restore();

  // Clip seluruh isi ke dalam sudut kartu
  ctx.save();
  roundRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.clip();

  // Header Biru Dongker
  ctx.fillStyle = "#0B1730";
  ctx.fillRect(cardX, cardY, cardW, headerH);

  // Garis aksen Orange
  ctx.fillStyle = "#F97316";
  ctx.fillRect(cardX, cardY + headerH, cardW, 4);

  let y = cardY + 24;
  const cx = W / 2;

  if (logoImg) {
    const boxSize = 52;
    roundRect(ctx, cx - boxSize / 2, y, boxSize, boxSize, 12);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();

    const ratio = Math.min(
      (boxSize - 10) / logoImg.width,
      (boxSize - 10) / logoImg.height
    );
    const dw = logoImg.width * ratio;
    const dh = logoImg.height * ratio;
    ctx.drawImage(
      logoImg,
      cx - dw / 2,
      y + (boxSize - dh) / 2,
      dw,
      dh
    );
    y += boxSize + 14;
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 19px ${font}`;
  ctx.fillText(data.businessName, cx, y + 14);
  y += 26;

  if (data.businessAddress) {
    ctx.fillStyle = "#BCCCE5";
    ctx.font = `400 11px ${font}`;
    const addr =
      data.businessAddress.length > 48
        ? `${data.businessAddress.slice(0, 45)}...`
        : data.businessAddress;
    ctx.fillText(addr, cx, y + 10);
    y += 18;
  }

  if (data.businessPhone) {
    ctx.fillStyle = "#BCCCE5";
    ctx.font = `500 11px ${font}`;
    ctx.fillText(`WA: ${formatPhoneDisplay(data.businessPhone)}`, cx, y + 10);
    y += 18;
  }

  // Status pill
  y += 8;
  const pillW = 86;
  const pillH = 22;
  roundRect(ctx, cx - pillW / 2, y, pillW, pillH, 11);
  ctx.fillStyle = "rgba(249, 115, 22, 0.22)";
  ctx.fill();
  ctx.strokeStyle = "rgba(253, 186, 116, 0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#FDBA74";
  ctx.font = `700 10.5px ${font}`;
  ctx.fillText(
    data.status === "void" ? "DIBATALKAN" : "LUNAS",
    cx,
    y + 15
  );

  // Body area
  const left = cardX + 22;
  const right = cardX + cardW - 22;
  y = cardY + headerH + 22;

  const drawRow = (
    label: string,
    value: string,
    opts?: { color?: string; bold?: boolean; size?: number }
  ) => {
    const size = opts?.size ?? 12;
    ctx.font = `${opts?.bold ? 700 : 500} ${size}px ${font}`;
    ctx.textAlign = "left";
    ctx.fillStyle = opts?.color ?? "#64748B";
    ctx.fillText(label, left, y);
    ctx.textAlign = "right";
    ctx.fillStyle = opts?.bold ? "#0B1730" : opts?.color ?? "#1E293B";
    ctx.fillText(value, right, y);
    y += 22;
  };

  drawRow("No. Nota", data.invoiceNumber, { bold: true });
  drawRow("Tanggal", formatDateTimeID(data.createdAt));
  drawRow("Kasir", data.cashierName || "-");
  if (data.customerName) {
    drawRow("Pelanggan", data.customerName, { bold: true });
  }

  const drawDashed = () => {
    ctx.save();
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(left, y - 4);
    ctx.lineTo(right, y - 4);
    ctx.stroke();
    ctx.restore();
    y += 16;
  };

  drawDashed();

  // Items
  for (const layout of itemLayouts) {
    const { item, lines } = layout;
    ctx.textAlign = "left";
    ctx.fillStyle = "#0B1730";
    ctx.font = `700 12.5px ${font}`;
    let lineY = y;
    for (const line of lines) {
      ctx.fillText(line, left, lineY);
      lineY += 17;
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#0B1730";
    ctx.font = `700 12.5px ${font}`;
    ctx.fillText(formatRupiah(item.line_total), right, y);

    ctx.textAlign = "left";
    ctx.fillStyle = "#64748B";
    ctx.font = `500 11px ${font}`;
    ctx.fillText(
      `${item.qty} × ${formatRupiah(item.unit_price)}`,
      left,
      lineY
    );

    y = lineY + 18;
  }

  y += 4;
  drawDashed();

  // Totals
  drawRow("Subtotal", formatRupiah(data.subtotal));
  if (data.discountAmount > 0) {
    drawRow("Diskon", `-${formatRupiah(data.discountAmount)}`, {
      color: "#E11D48",
    });
  }
  if (data.taxEnabled && data.taxAmount > 0) {
    drawRow(
      `${data.taxName} ${data.taxRate}%${data.taxMode === "inclusive" ? " (incl)" : ""}`,
      formatRupiah(data.taxAmount)
    );
  }

  // Highlight TOTAL box (Biru Dongker + Orange)
  roundRect(ctx, left - 4, y - 6, right - left + 8, 40, 10);
  ctx.fillStyle = "#0B1730";
  ctx.fill();

  ctx.textAlign = "left";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 13.5px ${font}`;
  ctx.fillText("TOTAL", left + 10, y + 19);

  ctx.textAlign = "right";
  ctx.fillStyle = "#FDBA74";
  ctx.font = `800 16px ${font}`;
  ctx.fillText(formatRupiah(data.totalAmount), right - 10, y + 20);
  y += 50;

  drawRow(
    `Bayar (${PAYMENT_METHOD_LABELS[data.paymentMethod]})`,
    formatRupiah(data.cashReceived),
    { bold: true }
  );
  if (data.paymentMethod === "cash") {
    drawRow("Kembalian", formatRupiah(data.changeAmount), {
      color: "#EA580C",
      bold: true,
    });
  }

  y += 4;
  drawDashed();

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#64748B";
  ctx.font = `400 11px ${font}`;
  for (const line of footerLines) {
    ctx.fillText(line, cx, y);
    y += 16;
  }

  y += 10;
  ctx.font = `700 11px ${font}`;
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("Nota digital oleh LavePOS", cx, y);

  ctx.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat foto nota."));
      },
      "image/png",
      0.95
    );
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Mengirim nota ke WhatsApp beserta foto nota (PNG):
 * - Di HP (Android/iOS) yang mendukung Web Share API file: langsung membuka
 *   menu berbagi dengan lampiran FOTO NOTA + teks nota ke WhatsApp.
 * - Di Desktop: otomatis menyalin gambar ke clipboard (bila didukung) +
 *   mengunduh file PNG + membuka chat wa.me agar tinggal tekan Ctrl+V / lampirkan.
 */
export async function shareReceiptWithImageToWhatsApp(params: {
  data: PrintableReceiptData;
  waUrl: string;
  messageText: string;
}): Promise<"shared" | "clipboard_and_wa" | "downloaded_and_wa" | "cancelled"> {
  const blob = await generateReceiptImageBlob(params.data);
  const filename = `nota-${params.data.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "")}.png`;
  const file = new File([blob], filename, { type: "image/png" });

  // 1. Mobile / browser yang mendukung berbagi file langsung ke WhatsApp
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: `Nota ${params.data.invoiceNumber}`,
        text: params.messageText,
        files: [file],
      });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return "cancelled";
      }
      // Lanjut ke fallback desktop bila share API gagal
    }
  }

  // 2. Fallback Desktop: salin foto ke clipboard (Ctrl+V di WA Web) + unduh PNG + buka wa.me
  let copied = false;
  try {
    if (
      typeof ClipboardItem !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === "function"
    ) {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      copied = true;
    }
  } catch {
    copied = false;
  }

  downloadBlob(blob, filename);
  window.open(params.waUrl, "_blank", "noopener,noreferrer");

  return copied ? "clipboard_and_wa" : "downloaded_and_wa";
}
