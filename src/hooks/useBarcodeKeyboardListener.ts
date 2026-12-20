"use client";

import { useEffect, useRef } from "react";

interface UseBarcodeKeyboardListenerOptions {
  /** Callback saat barcode valid selesai discan oleh scanner HID (USB/Bluetooth). */
  onScan: (code: string) => void;
  /** Aktifkan/nonaktifkan listener (mis. matikan saat modal form sedang terbuka). */
  enabled?: boolean;
  /** Panjang minimum barcode agar tidak salah memicu tombol Enter biasa. */
  minLength?: number;
  /** Jeda maksimum antar karakter (ms) untuk dianggap berasal dari scanner HID. */
  maxIntervalMs?: number;
  /** Cooldown (ms) untuk mencegah scan ganda beruntun dari barcode yang sama. */
  cooldownMs?: number;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return true;
  }
  return target.isContentEditable;
}

/**
 * Listener global untuk barcode scanner USB/Bluetooth (mode HID keyboard wedge).
 * Scanner HID mengetik karakter sangat cepat (< 50–60ms per karakter) lalu menekan Enter.
 * Ketikan manusia normal di form/search box tidak terganggu.
 */
export function useBarcodeKeyboardListener({
  onScan,
  enabled = true,
  minLength = 4,
  maxIntervalMs = 65,
  cooldownMs = 800,
}: UseBarcodeKeyboardListenerOptions) {
  const onScanRef = useRef(onScan);
  const bufferRef = useRef<string>("");
  const lastKeyTimeRef = useRef<number>(0);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const clearBuffer = () => {
      bufferRef.current = "";
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Abaikan shortcut kombinasi Ctrl/Alt/Meta
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      // Jangan ganggu saat user sedang mengetik di input / textarea / select
      if (isEditableElement(e.target)) {
        clearBuffer();
        return;
      }

      const now = Date.now();
      const gap = now - lastKeyTimeRef.current;

      if (e.key === "Enter") {
        const candidate = bufferRef.current.trim();
        clearBuffer();

        if (candidate.length >= minLength && gap <= maxIntervalMs * 2) {
          e.preventDefault();
          const last = lastScanRef.current;
          if (last.code === candidate && now - last.at < cooldownMs) {
            return;
          }
          lastScanRef.current = { code: candidate, at: now };
          onScanRef.current(candidate);
        }
        return;
      }

      // Hanya kumpulkan karakter cetak tunggal (angka/huruf/simbol barcode)
      if (e.key.length === 1) {
        if (lastKeyTimeRef.current > 0 && gap > maxIntervalMs) {
          bufferRef.current = e.key;
        } else {
          bufferRef.current += e.key;
        }
        lastKeyTimeRef.current = now;

        if (resetTimerRef.current !== null) {
          window.clearTimeout(resetTimerRef.current);
        }
        resetTimerRef.current = window.setTimeout(clearBuffer, maxIntervalMs * 3);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      clearBuffer();
    };
  }, [enabled, minLength, maxIntervalMs, cooldownMs]);
}
