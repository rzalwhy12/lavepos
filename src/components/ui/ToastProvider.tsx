"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertCircle, CheckCircle2, Info, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastType = "success" | "error" | "info" | "undo";

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastContextValue {
  showToast: (toast: Omit<ToastItem, "id">) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  undo: (title: string, onUndo: () => void, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (toast: Omit<ToastItem, "id">) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const duration = toast.duration ?? (toast.type === "undo" ? 5000 : 3800);

      setToasts((prev) => [...prev.slice(-3), { ...toast, id, duration }]);

      window.setTimeout(() => {
        removeToast(id);
      }, duration);
    },
    [removeToast]
  );

  const success = useCallback(
    (title: string, description?: string) =>
      showToast({ type: "success", title, description }),
    [showToast]
  );

  const error = useCallback(
    (title: string, description?: string) =>
      showToast({ type: "error", title, description, duration: 5200 }),
    [showToast]
  );

  const info = useCallback(
    (title: string, description?: string) =>
      showToast({ type: "info", title, description }),
    [showToast]
  );

  const undo = useCallback(
    (title: string, onUndo: () => void, description?: string) =>
      showToast({
        type: "undo",
        title,
        description,
        actionLabel: "Urungkan",
        onAction: onUndo,
        duration: 5000,
      }),
    [showToast]
  );

  return (
    <ToastContext.Provider value={{ showToast, success, error, info, undo }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:left-auto sm:right-6 sm:items-end"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={cn(
              "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border p-3.5 shadow-float transition-all",
              toast.type === "success" &&
                "border-navy-200 bg-white text-navy-900",
              toast.type === "error" &&
                "border-rose-200 bg-white text-navy-900",
              toast.type === "info" &&
                "border-slate-200 bg-white text-navy-900",
              toast.type === "undo" &&
                "border-navy-800 bg-navy-900 text-white"
            )}
          >
            <div className="mt-0.5 shrink-0">
              {toast.type === "success" && (
                <CheckCircle2 className="h-5 w-5 text-accent-500" />
              )}
              {toast.type === "error" && (
                <AlertCircle className="h-5 w-5 text-rose-600" />
              )}
              {toast.type === "info" && (
                <Info className="h-5 w-5 text-navy-600" />
              )}
              {toast.type === "undo" && (
                <RotateCcw className="h-4 w-4 text-accent-400" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug">{toast.title}</p>
              {toast.description && (
                <p
                  className={cn(
                    "mt-0.5 text-xs leading-snug",
                    toast.type === "undo" ? "text-slate-300" : "text-slate-500"
                  )}
                >
                  {toast.description}
                </p>
              )}
            </div>

            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  removeToast(toast.id);
                }}
                className="shrink-0 rounded-xl bg-accent-500 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-accent-400"
              >
                {toast.actionLabel}
              </button>
            )}

            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              aria-label="Tutup notifikasi"
              className={cn(
                "shrink-0 rounded-lg p-1 transition",
                toast.type === "undo"
                  ? "text-slate-400 hover:bg-slate-800 hover:text-white"
                  : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              )}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast harus digunakan di dalam ToastProvider.");
  }
  return ctx;
}
