"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CloudOff, Loader2, Wifi } from "lucide-react";
import {
  getTenantCatalog,
  listSyncQueue,
  SYNC_STATE_EVENT,
  type SyncQueueItem,
} from "@/lib/offline/db";
import { runSyncQueue } from "@/lib/offline/syncEngine";
import { SyncQueueModal } from "@/components/offline/SyncQueueModal";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";

interface OfflineStatusBarProps {
  tenantId: string;
  tenantName: string;
  /** Compact mode untuk header mobile */
  compact?: boolean;
}

export function OfflineStatusBar({
  tenantId,
  tenantName,
  compact = false,
}: OfflineStatusBarProps) {
  const toast = useToast();
  const [isOnline, setIsOnline] = useState(true);
  const [items, setItems] = useState<SyncQueueItem[]>([]);
  const [lastCatalogSyncAt, setLastCatalogSyncAt] = useState<string | null>(
    null
  );
  const [modalOpen, setModalOpen] = useState(false);

  const refreshLocalState = useCallback(async () => {
    const [queue, catalog] = await Promise.all([
      listSyncQueue(tenantId),
      getTenantCatalog(tenantId),
    ]);
    setItems(queue);
    setLastCatalogSyncAt(catalog?.updated_at ?? null);
  }, [tenantId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    void refreshLocalState();

    const triggerAutoSync = async (announce = false) => {
      if (!navigator.onLine) return;
      const res = await runSyncQueue(tenantId);
      await refreshLocalState();
      if (announce && !res.skipped && res.synced > 0) {
        toast.success(
          `${res.synced} transaksi offline tersinkron!`,
          res.conflicts > 0
            ? `${res.conflicts} konflik perlu ditinjau di panel Sync.`
            : "Data sudah masuk ke server."
        );
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      void triggerAutoSync(true);
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void triggerAutoSync(false);
      }
    };

    const handleStateEvent = () => {
      void refreshLocalState();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener(SYNC_STATE_EVENT, handleStateEvent);

    // Sync berkala setiap 30 detik bila ada item pending & online
    const interval = window.setInterval(() => {
      if (navigator.onLine) {
        void triggerAutoSync(false);
      }
    }, 30000);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener(SYNC_STATE_EVENT, handleStateEvent);
      window.clearInterval(interval);
    };
  }, [tenantId, refreshLocalState, toast]);

  const syncingCount = items.filter((i) => i.status === "syncing").length;
  const pendingCount = items.filter((i) => i.status === "pending").length;
  const issueCount = items.filter(
    (i) => i.status === "conflict" || i.status === "failed"
  ).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        title="Klik untuk melihat status offline & antrean sinkronisasi"
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition",
          !isOnline
            ? "border-amber-400/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
            : issueCount > 0
            ? "border-rose-400/40 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
            : syncingCount > 0 || pendingCount > 0
            ? "border-accent-400/40 bg-accent-500/20 text-accent-200 hover:bg-accent-500/30"
            : "border-emerald-400/25 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20",
          !compact && "w-full"
        )}
      >
        {!isOnline ? (
          <CloudOff className="h-3.5 w-3.5 shrink-0" />
        ) : syncingCount > 0 ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        ) : issueCount > 0 ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Wifi className="h-3.5 w-3.5 shrink-0" />
        )}

        <span className="truncate">
          {!isOnline
            ? "Offline"
            : syncingCount > 0
            ? "Syncing..."
            : issueCount > 0
            ? `${issueCount} Konflik`
            : pendingCount > 0
            ? `${pendingCount} Pending`
            : "Online"}
        </span>

        {!isOnline && (pendingCount > 0 || issueCount > 0) && (
          <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-extrabold text-navy-950">
            {pendingCount + issueCount}
          </span>
        )}
      </button>

      <SyncQueueModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        tenantId={tenantId}
        tenantName={tenantName}
        isOnline={isOnline}
        items={items}
        lastCatalogSyncAt={lastCatalogSyncAt}
        onRefreshState={refreshLocalState}
      />
    </>
  );
}
