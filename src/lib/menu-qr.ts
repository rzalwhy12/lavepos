"use client";

import QRCode from "qrcode";

/**
 * Helper client-side untuk membuat QR Code (barcode) link katalog menu online
 * lengkap dengan poster siap cetak (PNG) & unduhan QR polos (PNG).
 */

export async function generateMenuQrDataUrl(
  menuUrl: string,
  size = 360
): Promise<string> {
  return QRCode.toDataURL(menuUrl, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "H",
    color: {
      dark: "#0B1730",
      light: "#FFFFFF",
    },
  });
}

function drawRoundedRect(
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

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat file gambar PNG."));
      },
      "image/png",
      1.0
    );
  });
}

export async function generateMenuQrPlainBlob(menuUrl: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  await QRCode.toCanvas(canvas, menuUrl, {
    width: 800,
    margin: 3,
    errorCorrectionLevel: "H",
    color: {
      dark: "#0B1730",
      light: "#FFFFFF",
    },
  });
  return canvasToPngBlob(canvas);
}

export async function generateMenuQrPosterBlob(params: {
  businessName: string;
  businessAddress?: string | null;
  businessLogoUrl?: string | null;
  menuUrl: string;
}): Promise<Blob> {
  const W = 900;
  const H = 1260;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak didukung browser ini.");

  const font =
    '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

  // Canvas outer background
  ctx.fillStyle = "#F4F6FA";
  ctx.fillRect(0, 0, W, H);

  // Main white poster card
  const pad = 44;
  const cardX = pad;
  const cardY = pad;
  const cardW = W - pad * 2;
  const cardH = H - pad * 2;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 42);
  ctx.fillStyle = "#FFFFFF";
  ctx.shadowColor = "rgba(11, 23, 48, 0.10)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 42);
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Clip inner card for header banner
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 42);
  ctx.clip();

  // Navy header block
  const headerH = 268;
  const headerGrad = ctx.createLinearGradient(0, cardY, W, cardY + headerH);
  headerGrad.addColorStop(0, "#0B1730");
  headerGrad.addColorStop(1, "#162C54");
  ctx.fillStyle = headerGrad;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  // Orange accent strip
  ctx.fillStyle = "#F97316";
  ctx.fillRect(cardX, cardY + headerH, cardW, 10);

  // Business Logo (optional)
  let nameY = cardY + 128;
  if (params.businessLogoUrl) {
    const logoImg = await loadImage(params.businessLogoUrl);
    if (logoImg) {
      const boxSize = 96;
      const boxX = W / 2 - boxSize / 2;
      const boxY = cardY + 34;
      drawRoundedRect(ctx, boxX, boxY, boxSize, boxSize, 22);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();

      const scale = Math.min(
        (boxSize - 16) / logoImg.naturalWidth,
        (boxSize - 16) / logoImg.naturalHeight
      );
      const dw = logoImg.naturalWidth * scale;
      const dh = logoImg.naturalHeight * scale;
      ctx.drawImage(
        logoImg,
        W / 2 - dw / 2,
        boxY + boxSize / 2 - dh / 2,
        dw,
        dh
      );
      nameY = boxY + boxSize + 50;
    }
  }

  // Business Name
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 44px ${font}`;
  ctx.textAlign = "center";
  ctx.fillText(params.businessName.slice(0, 32), W / 2, nameY, cardW - 80);

  // Business Address (optional)
  if (params.businessAddress?.trim()) {
    ctx.fillStyle = "#CBD5E1";
    ctx.font = `500 22px ${font}`;
    ctx.fillText(
      params.businessAddress.trim().slice(0, 52),
      W / 2,
      nameY + 38,
      cardW - 96
    );
  }

  // Pill CTA badge
  const pillW = 540;
  const pillH = 54;
  const pillX = W / 2 - pillW / 2;
  const pillY = cardY + headerH + 54;
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 27);
  ctx.fillStyle = "#FFF7ED";
  ctx.fill();
  ctx.strokeStyle = "#FED7AA";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#C2410C";
  ctx.font = `800 22px ${font}`;
  ctx.textAlign = "center";
  ctx.fillText("SCAN UNTUK LIHAT MENU & PESAN", W / 2, pillY + 35);

  // Generate QR canvas
  const qrCanvas = document.createElement("canvas");
  const qrSize = 520;
  await QRCode.toCanvas(qrCanvas, params.menuUrl, {
    width: qrSize,
    margin: 2,
    errorCorrectionLevel: "H",
    color: {
      dark: "#0B1730",
      light: "#FFFFFF",
    },
  });

  // QR border frame
  const framePad = 24;
  const frameSize = qrSize + framePad * 2;
  const frameX = W / 2 - frameSize / 2;
  const frameY = pillY + pillH + 38;

  drawRoundedRect(ctx, frameX, frameY, frameSize, frameSize, 32);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#0B1730";
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.drawImage(qrCanvas, frameX + framePad, frameY + framePad, qrSize, qrSize);

  // 3-step instructions
  const stepY = frameY + frameSize + 56;
  ctx.fillStyle = "#0B1730";
  ctx.font = `700 22px ${font}`;
  ctx.fillText(
    "1. Buka Kamera HP   ·   2. Arahkan ke QR   ·   3. Pilih Menu & Pesan",
    W / 2,
    stepY,
    cardW - 60
  );

  // URL line
  ctx.fillStyle = "#475569";
  ctx.font = `600 20px monospace`;
  ctx.fillText(params.menuUrl, W / 2, stepY + 46, cardW - 72);

  // Bottom subtle footer
  ctx.fillStyle = "#94A3B8";
  ctx.font = `600 18px ${font}`;
  ctx.fillText("Didukung oleh LavePOS", W / 2, cardY + cardH - 36);

  ctx.restore();

  return canvasToPngBlob(canvas);
}

export function printMenuQrPoster(
  posterDataUrl: string,
  businessName: string
): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const existing = document.getElementById("lavepos-qr-print-frame");
  if (existing) existing.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "lavepos-qr-print-frame";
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

  const safeTitle = businessName.replace(/[<>&"']/g, "");
  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>QR Menu — ${safeTitle}</title>
  <style>
    @page { size: A5 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      background: #ffffff;
    }
    img {
      max-width: 100%;
      max-height: 95vh;
      object-fit: contain;
      display: block;
    }
  </style>
</head>
<body>
  <img src="${posterDataUrl}" alt="QR Menu ${safeTitle}" />
</body>
</html>`);
  doc.close();

  const triggerPrint = () => {
    const win = iframe.contentWindow;
    if (!win) {
      iframe.remove();
      return;
    }
    const cleanup = () => {
      window.setTimeout(() => iframe.remove(), 1500);
    };
    win.addEventListener("afterprint", cleanup, { once: true });
    win.focus();
    win.print();
    window.setTimeout(cleanup, 60000);
  };

  const img = doc.images?.[0];
  if (!img || img.complete) {
    window.setTimeout(triggerPrint, 100);
  } else {
    img.addEventListener("load", () => window.setTimeout(triggerPrint, 100), {
      once: true,
    });
    img.addEventListener("error", () => window.setTimeout(triggerPrint, 100), {
      once: true,
    });
  }

  return true;
}
