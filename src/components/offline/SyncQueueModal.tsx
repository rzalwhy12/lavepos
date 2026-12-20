"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import type { SyncQueueItem } from "@/lib/offline/db";
import { deleteSyncItem, updateSyncItem } from "@/lib/offline/db";
import { exportSyncQueueAsJson, runSyncQueue } from "@/lib/offline/syncEngine";
import { refreshTenantCatalogFromSupabase } from "@/lib/offline/catalogCache";
import { formatDateTimeID, formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";

interface SyncQueueModalProps {
  open: boolean;
  onClose: () => void;
  tenantId: string;
  tenantName: string;
  isOnline: boolean;
  items: SyncQueueItem[];
  lastCatalogSyncAt?: string | null;
  onRefreshState: () => Promise<void>;
}

export function SyncQueueModal({
  open,
  onClose,
  tenantId,
  tenantName,
  isOnline,
  items,
  lastCatalogSyncAt,
  onRefreshState,
}: SyncQueueModalProps) {
  const toast = useToast();
  const [syncing, setSyncing] = useState(false);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const pendingCount = items.filter(
    (i) => i.status === "pending" || i.status === "syncing"
  ).length;
  const conflictCount = items.filter((i) => i.status === "conflict").length;
  const failedCount = items.filter((i) => i.status === "failed").length;

  const handleSyncNow = async () => {
    if (!isOnline) {
      toast.error(
        "Masih offline",
        "Sambungkan internet terlebih dahulu untuk menyinkronkan data."
      );
      return;
    }
    setSyncing(true);
    try {
      const res = await runSyncQueue(tenantId, { includeFailed: true });
      await onRefreshState();
      if (res.skipped) return;
      if (res.synced > 0) {
        toast.success(
          `${res.synced} data berhasil disinkronkan!`,
          res.conflicts > 0 || res.failed > 0
            ? `${res.conflicts} konflik, ${res.failed} gagal — silakan tinjau.`
            : "Seluruh antrean sudah bersih."
        );
      } else if (res.conflicts > 0 || res.failed > 0) {
        toast.error(
          "Sebagian data perlu ditinjau",
          `${res.conflicts} konflik, ${res.failed} gagal.`
        );
      } else {
        toast.info("Tidak ada antrean yang perlu disinkronkan.");
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleRefreshCatalog = async () => {
    if (!isOnline) {
      toast.error("Tidak dapat memperbarui katalog saat offline.");
      return;
    }
    setRefreshingCatalog(true);
    try {
      const rec = await refreshTenantCatalogFromSupabase(tenantId);
      await onRefreshState();
      toast.success(
        "Katalog offline diperbarui!",
        `${rec?.products.length ?? 0} produk & barcode tersimpan di perangkat.`
      );
    } catch {
      toast.error("Gagal memperbarui katalog offline.");
    } finally {
      setRefreshingCatalog(false);
    }
  };

  const handleRetryItem = async (item: SyncQueueItem) => {
    setBusyKey(item.idempotency_key);
    try {
      await updateSyncItem(item.idempotency_key, {
        status: "pending",
        last_error: null,
      });
      await onRefreshState();
      if (isOnline) {
        await handleSyncNow();
      } else {
        toast.info("Ditandai untuk dicoba ulang saat kembali online.");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteItem = async (item: SyncQueueItem) => {
    if (
      !window.confirm(
        `Hapus permanen antrean "${item.offline_ref}"?\n\nPastikan data ini sudah dicatat atau diekspor sebagai backup JSON bila diperlukan.`
      )
    ) {
      return;
    }
    setBusyKey(item.idempotency_key);
    try {
      await deleteSyncItem(item.idempotency_key);
      await onRefreshState();
      toast.success(`Antrean ${item.offline_ref} dihapus.`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportBackup = async () => {
    const count = await exportSyncQueueAsJson(tenantId, tenantName);
    toast.success(
      "Backup JSON diunduh!",
      `Berisi ${count} item antrean offline.`
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Status Offline & Sinkronisasi"
      subtitle={`Usaha: ${tenantName}`}
      size="lg"
    >
      <div className="space-y-4">
        {/* Status Summary Bar */}
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-xs",
            !isOnline
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : conflictCount > 0 || failedCount > 0
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          )}
        >
          <div className="flex items-start gap-2.5">
            {!isOnline ? (
              <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            ) : conflictCount > 0 || failedCount > 0 ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            )}
            <div>
              <p className="font-extrabold">
                {!isOnline
                  ? "Mode Offline Aktif"
                  : conflictCount > 0
                  ? `${conflictCount} Konflik Perlu Ditinjau`
                  : failedCount > 0
                  ? `${failedCount} Transaksi Gagal Sinkron`
                  : pendingCount > 0
                  ? `${pendingCount} Data Menunggu Sinkronisasi`
                  : "Online & Semua Data Tersinkron"}
              </p>
              <p className="mt-0.5 opacity-85">
                {lastCatalogSyncAt
                  ? `Katalog offline terakhir diperbarui: ${formatDateTimeID(
                      lastCatalogSyncAt
                    )}`
                  : "Katalog offline akan tersimpan otomatis saat Anda membuka Kasir."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={refreshingCatalog || !isOnline}
              onClick={handleRefreshCatalog}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-navy-900 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  refreshingCatalog && "animate-spin"
                )}
              />
              Refresh Katalog
            </button>

            <button
              type="button"
              disabled={syncing || !isOnline || items.length === 0}
              onClick={handleSyncNow}
              className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {syncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Sync Sekarang
            </button>
          </div>
        </div>

        {/* Notice */}
        <div className="rounded-xl border border-navy-100 bg-navy-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-navy-800">
          <strong>Catatan:</strong> Nomor struk sementara (
          <code className="font-mono font-bold">OFF-...</code>) dan pengurangan
          stok offline bersifat lokal hingga sinkronisasi ke server berhasil.
          Item berstatus <strong>Konflik</strong> tidak akan memblokir antrean
          transaksi lain.
        </div>

        {/* Queue List */}
        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
            <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
            <p className="font-bold text-navy-900">Antrean Bersih</p>
            <p className="mt-0.5 text-xs text-slate-400">
              Tidak ada transaksi offline yang tertunda di perangkat ini.
            </p>
          </div>
        ) : (
          <div className="max-h-[48vh] space-y-2.5 overflow-y-auto pr-1">
            {items.map((item) => {
              const busy = busyKey === item.idempotency_key;
              return (
                <div
                  key={item.idempotency_key}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-soft"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.entity_type === "pos_transaction" ? (
                          <ShoppingBag className="h-3.5 w-3.5 text-navy-600" />
                        ) : (
                          <ScanBarcode className="h-3.5 w-3.5 text-accent-600" />
                        )}
                        <span className="font-mono text-xs font-extrabold text-navy-900">
                          {item.offline_ref}
                        </span>
                        {item.status === "pending" && (
                          <Badge variant="orange">
                            <Clock className="h-3 w-3" />
                            Pending
                          </Badge>
                        )}
                        {item.status === "syncing" && (
                          <Badge variant="navy">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Syncing...
                          </Badge>
                        )}
                        {item.status === "failed" && (
                          <Badge variant="rose">Gagal</Badge>
                        )}
                        {item.status === "conflict" && (
                          <Badge variant="amber">Konflik</Badge>
                        )}
                      </div>

                      <p className="mt-1 text-xs font-semibold text-slate-800">
                        {item.summary.label}
                      </p>
                      <p className="text-[11px] tabular-nums text-slate-400">
                        {formatDateTimeID(item.created_at)}
                        {item.retry_count > 0 &&
                          ` · Percobaan ${item.retry_count}×`}
                      </p>
                    </div>

                    {item.entity_type === "pos_transaction" && (
                      <p className="text-sm font-extrabold tabular-nums text-navy-900">
                        {formatRupiah(item.summary.total_amount)}
                      </p>
                    )}
                  </div>

                  {item.last_error && (
                    <p className="mt-2 rounded-xl border border-rose-100 bg-rose-50 px-3 py-1.5 text-[11px] font-medium text-rose-700">
                      {item.last_error}
                    </p>
                  )}

                  <div className="mt-2.5 flex flex-wrap justify-end gap-1.5">
                    {(item.status === "failed" || item.status === "conflict") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRetryItem(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50 px-2.5 py-1.5 text-[11px] font-bold text-navy-800 hover:bg-navy-100"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Coba Ulang
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteItem(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3 w-3" />
                      Hapus
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export Backup JSON
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800"
          >
            Tutup
          </button>
        </div>
      </div>
    </Modal>
  );
}
