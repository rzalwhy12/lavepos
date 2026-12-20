"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Camera,
  Flashlight,
  FlashlightOff,
  Keyboard,
  Loader2,
  RefreshCw,
  ScanBarcode,
  ShieldAlert,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
  title?: string;
  subtitle?: string;
  /** Jika true, modal langsung tertutup begitu 1 barcode berhasil terbaca. */
  closeOnScan?: boolean;
  /** Cooldown (ms) antar scan agar tidak double-add barang. */
  cooldownMs?: number;
}

function playScanBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1046, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    window.setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch {
    // Abaikan bila browser memblokir audio otomatis
  }
}

function triggerScanFeedback() {
  playScanBeep();
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(70);
    }
  } catch {
    // Abaikan bila perangkat tidak mendukung getaran
  }
}

type CameraStatus = "starting" | "scanning" | "error";

export function BarcodeScannerModal({
  open,
  onClose,
  onScan,
  title = "Scan Barcode Barang",
  subtitle = "Arahkan kamera ke barcode (EAN-13, EAN-8, UPC, Code-128, QR).",
  closeOnScan = true,
  cooldownMs = 800,
}: BarcodeScannerModalProps) {
  const reactId = useId();
  const readerId = `lavepos-barcode-reader-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const scannerRef = useRef<{
    stop: () => Promise<void>;
    clear: () => void;
    getRunningTrackCameraCapabilities?: () => {
      torchFeature?: () => {
        isSupported: () => boolean;
        apply: (on: boolean) => Promise<void>;
      };
    };
  } | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);

  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment"
  );
  const [status, setStatus] = useState<CameraStatus>("starting");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const stopScanner = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    setTorchSupported(false);
    setTorchOn(false);
    if (!instance) return;
    try {
      await instance.stop();
    } catch {
      // Scanner mungkin sudah berhenti
    }
    try {
      instance.clear();
    } catch {
      // Abaikan cleanup error
    }
  }, []);

  useEffect(() => {
    if (!open) {
      void stopScanner();
      setLastCode(null);
      setManualCode("");
      setShowManual(false);
      return;
    }

    let cancelled = false;

    const startScanner = async () => {
      setStatus("starting");
      setErrorMsg(null);
      setTorchSupported(false);
      setTorchOn(false);

      // Peringatan HTTPS untuk browser non-localhost
      if (
        typeof window !== "undefined" &&
        !window.isSecureContext &&
        window.location.hostname !== "localhost" &&
        window.location.hostname !== "127.0.0.1"
      ) {
        setStatus("error");
        setErrorMsg(
          "Akses kamera membutuhkan koneksi aman (HTTPS). Gunakan HTTPS (lavepos.com) atau ketik barcode secara manual di bawah."
        );
        setShowManual(true);
        return;
      }

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setStatus("error");
        setErrorMsg(
          "Browser ini tidak mendukung akses kamera. Gunakan input barcode manual atau scanner USB/Bluetooth."
        );
        setShowManual(true);
        return;
      }

      await stopScanner();
      // Pastikan elemen container sudah ter-mount di DOM
      await new Promise((r) => window.setTimeout(r, 60));
      if (cancelled) return;

      const el = document.getElementById(readerId);
      if (!el) return;

      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          "html5-qrcode"
        );
        if (cancelled) return;

        const scanner = new Html5Qrcode(readerId, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
          verbose: false,
        });

        scannerRef.current = scanner;

        await scanner.start(
          { facingMode },
          {
            fps: 12,
            qrbox: (viewfinderW: number, viewfinderH: number) => {
              const w = Math.min(300, Math.floor(viewfinderW * 0.82));
              const h = Math.min(180, Math.floor(viewfinderH * 0.56));
              return { width: Math.max(180, w), height: Math.max(110, h) };
            },
            aspectRatio: 1.333,
          },
          (decodedText: string) => {
            const clean = decodedText.trim();
            if (!clean) return;
            const now = Date.now();
            const last = lastScanRef.current;
            if (last.code === clean && now - last.at < cooldownMs) {
              return;
            }
            lastScanRef.current = { code: clean, at: now };
            setLastCode(clean);
            triggerScanFeedback();
            onScanRef.current(clean);
            if (closeOnScan) {
              void stopScanner().then(() => onCloseRef.current());
            }
          },
          () => {
            // Frame tanpa barcode adalah normal, tidak perlu tampilkan error
          }
        );

        if (cancelled) {
          await stopScanner();
          return;
        }

        setStatus("scanning");

        // Deteksi dukungan lampu senter (torch/flash) jika tersedia
        try {
          const caps = scanner.getRunningTrackCameraCapabilities?.();
          const torch = caps?.torchFeature?.();
          if (torch && torch.isSupported()) {
            setTorchSupported(true);
          }
        } catch {
          setTorchSupported(false);
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        let friendly =
          "Tidak dapat menyalakan kamera. Gunakan input manual atau scanner USB/Bluetooth.";
        if (
          msg.toLowerCase().includes("permission") ||
          msg.toLowerCase().includes("notallowederror") ||
          msg.toLowerCase().includes("denied")
        ) {
          friendly =
            "Izin kamera ditolak oleh browser. Aktifkan izin kamera pada ikon gembok di address bar, lalu klik Coba Lagi.";
        } else if (
          msg.toLowerCase().includes("notfounderror") ||
          msg.toLowerCase().includes("no camera")
        ) {
          friendly =
            "Kamera tidak ditemukan pada perangkat ini. Anda tetap bisa mengetik barcode secara manual.";
        }
        setStatus("error");
        setErrorMsg(friendly);
        setShowManual(true);
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      void stopScanner();
    };
  }, [open, facingMode, readerId, cooldownMs, closeOnScan, retryTick, stopScanner]);

  const handleToggleTorch = async () => {
    try {
      const torch =
        scannerRef.current?.getRunningTrackCameraCapabilities?.()?.torchFeature?.();
      if (!torch || !torch.isSupported()) return;
      const next = !torchOn;
      await torch.apply(next);
      setTorchOn(next);
    } catch {
      // Abaikan bila gagal mengubah torch
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualCode.trim();
    if (!clean) return;
    triggerScanFeedback();
    setLastCode(clean);
    onScanRef.current(clean);
    setManualCode("");
    if (closeOnScan) {
      void stopScanner().then(() => onCloseRef.current());
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/75 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          void stopScanner().then(onClose);
        }
      }}
    >
      <div className="auth-pop-in w-full max-w-md overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-float sm:rounded-3xl">
        {/* Header Navy */}
        <div className="flex items-start justify-between gap-3 bg-navy-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-500/20 text-accent-400">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold sm:text-base">{title}</h2>
              <p className="text-[11px] text-navy-200">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void stopScanner().then(onClose)}
            aria-label="Tutup scanner"
            className="rounded-xl p-1.5 text-navy-200 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3.5 p-4 sm:p-5">
          {/* Camera Viewport */}
          <div className="relative overflow-hidden rounded-2xl border border-navy-200 bg-navy-950">
            <div
              id={readerId}
              className="min-h-[240px] w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
            />

            {status === "starting" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-navy-950/90 text-white">
                <Loader2 className="h-7 w-7 animate-spin text-accent-400" />
                <p className="text-xs font-semibold text-navy-100">
                  Menyiapkan kamera...
                </p>
              </div>
            )}

            {status === "error" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-navy-950/95 px-5 text-center text-white">
                <ShieldAlert className="h-8 w-8 text-accent-400" />
                <p className="text-xs leading-relaxed text-navy-100">
                  {errorMsg}
                </p>
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-3.5 py-2 text-xs font-bold text-white hover:bg-accent-600"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Coba Lagi
                </button>
              </div>
            )}

            {status === "scanning" && (
              <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-950/80 px-3 py-1 text-[11px] font-bold text-white backdrop-blur">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                  {lastCode
                    ? `Terbaca: ${lastCode}`
                    : "Sedang memindai barcode..."}
                </span>
              </div>
            )}
          </div>

          {/* Camera Controls */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setFacingMode((prev) =>
                  prev === "environment" ? "user" : "environment"
                )
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-navy-200 bg-navy-50 px-3 py-2 text-xs font-bold text-navy-900 hover:bg-navy-100"
            >
              <Camera className="h-3.5 w-3.5" />
              {facingMode === "environment"
                ? "Kamera Belakang"
                : "Kamera Depan"}
            </button>

            {torchSupported && (
              <button
                type="button"
                onClick={handleToggleTorch}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition",
                  torchOn
                    ? "border-accent-400 bg-accent-500 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                )}
              >
                {torchOn ? (
                  <FlashlightOff className="h-3.5 w-3.5" />
                ) : (
                  <Flashlight className="h-3.5 w-3.5" />
                )}
                {torchOn ? "Matikan Flash" : "Flash"}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowManual((v) => !v)}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition",
                showManual
                  ? "border-navy-900 bg-navy-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              )}
            >
              <Keyboard className="h-3.5 w-3.5" />
              Input Manual
            </button>
          </div>

          {/* Manual Barcode Input Fallback */}
          {showManual && (
            <form onSubmit={handleManualSubmit} className="flex gap-2">
              <input
                type="text"
                autoFocus
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Ketik atau paste kode barcode..."
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-mono font-bold text-navy-900 outline-none focus:border-accent-500 focus:bg-white"
              />
              <button
                type="submit"
                className="shrink-0 rounded-xl bg-accent-500 px-4 py-2.5 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
              >
                Gunakan
              </button>
            </form>
          )}

          <p className="text-center text-[11px] text-slate-400">
            Tips: Di komputer, scanner USB/Bluetooth langsung aktif otomatis
            tanpa perlu membuka modal ini.
          </p>
        </div>
      </div>
    </div>
  );
}
