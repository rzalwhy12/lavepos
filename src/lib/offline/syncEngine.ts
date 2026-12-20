"use client";

import { createClient } from "@/lib/supabase/client";
import {
  deleteSyncItem,
  emitSyncStateChanged,
  listSyncQueue,
  updateSyncItem,
  type OfflineBarcodePayload,
  type OfflineTransactionPayload,
  type SyncQueueItem,
} from "@/lib/offline/db";
import { downloadBlob } from "@/lib/receipt-image";

export interface SyncRunResult {
  synced: number;
  failed: number;
  conflicts: number;
  remaining: number;
  skipped?: boolean;
}

let inFlight = false;

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg =
    err instanceof Error
      ? err.message.toLowerCase()
      : typeof err === "object" && err && "message" in err
      ? String((err as { message: unknown }).message).toLowerCase()
      : String(err ?? "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("timeout")
  );
}

function isConflictError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("stok") ||
    lower.includes("tidak cukup") ||
    lower.includes("tidak aktif") ||
    lower.includes("tidak ditemukan") ||
    lower.includes("duplicate key") ||
    lower.includes("idx_products_tenant_barcode") ||
    lower.includes("masa aktif langganan") ||
    lower.includes("tidak memiliki akses")
  );
}

export function generateOfflineRef(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `OFF-${yy}${mm}${dd}-${rand}`;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

async function processSingleItem(item: SyncQueueItem): Promise<{
  outcome: "synced" | "conflict" | "failed" | "network_down";
  error?: string;
}> {
  const supabase = createClient();

  if (item.entity_type === "pos_transaction") {
    const p = item.payload as OfflineTransactionPayload;
    const rpcItems = p.items.map((it) => ({
      product_id: it.product_id,
      qty: it.qty,
    }));

    const notePrefix = `[Offline ${item.offline_ref}]`;
    const mergedNotes = p.notes ? `${notePrefix} ${p.notes}` : notePrefix;

    // Panggil RPC idempoten sync_pos_transaction; fallback ke create_pos_transaction bila migrasi 0023 belum dijalankan
    let rpcRes = await supabase.rpc("sync_pos_transaction", {
      p_tenant_id: item.tenant_id,
      p_idempotency_key: item.idempotency_key,
      p_client_offline_ref: item.offline_ref,
      p_items: rpcItems,
      p_payment_method: p.payment_method,
      p_cash_received: p.cash_received,
      p_discount_type: p.discount_type,
      p_discount_value: p.discount_value,
      p_customer_id: p.customer_id,
      p_customer_name: p.customer_name,
      p_customer_phone: p.customer_phone,
      p_shift_id: p.shift_id,
      p_notes: mergedNotes,
    });

    if (
      rpcRes.error &&
      rpcRes.error.message.includes("sync_pos_transaction")
    ) {
      rpcRes = await supabase.rpc("create_pos_transaction", {
        p_tenant_id: item.tenant_id,
        p_items: rpcItems,
        p_payment_method: p.payment_method,
        p_cash_received: p.cash_received,
        p_discount_type: p.discount_type,
        p_discount_value: p.discount_value,
        p_customer_id: p.customer_id,
        p_customer_name: p.customer_name,
        p_customer_phone: p.customer_phone,
        p_shift_id: p.shift_id,
        p_notes: mergedNotes,
      });
    }

    if (rpcRes.error) {
      if (isNetworkError(rpcRes.error)) {
        return { outcome: "network_down", error: "Koneksi terputus saat sinkronisasi." };
      }
      if (isConflictError(rpcRes.error.message)) {
        return { outcome: "conflict", error: rpcRes.error.message };
      }
      return { outcome: "failed", error: rpcRes.error.message };
    }

    return { outcome: "synced" };
  }

  if (item.entity_type === "product_barcode") {
    const p = item.payload as OfflineBarcodePayload;
    const { error } = await supabase
      .from("products")
      .update({ barcode: p.barcode })
      .eq("id", p.product_id)
      .eq("tenant_id", item.tenant_id);

    if (error) {
      if (isNetworkError(error)) {
        return { outcome: "network_down", error: "Koneksi terputus." };
      }
      if (isConflictError(error.message)) {
        return { outcome: "conflict", error: error.message };
      }
      return { outcome: "failed", error: error.message };
    }

    return { outcome: "synced" };
  }

  return { outcome: "failed", error: "Tipe antrean tidak dikenali." };
}

/**
 * Menjalankan sinkronisasi antrean offline secara berurutan (FIFO) & idempoten.
 * Item `conflict` atau `failed` ditandai agar bisa direview tanpa memblokir item lain.
 */
export async function runSyncQueue(
  tenantId: string,
  options?: { includeFailed?: boolean }
): Promise<SyncRunResult> {
  if (inFlight || !tenantId) {
    return { synced: 0, failed: 0, conflicts: 0, remaining: 0, skipped: true };
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const q = await listSyncQueue(tenantId);
    return {
      synced: 0,
      failed: 0,
      conflicts: q.filter((i) => i.status === "conflict").length,
      remaining: q.length,
      skipped: true,
    };
  }

  inFlight = true;
  emitSyncStateChanged();

  let synced = 0;
  let failed = 0;
  let conflicts = 0;

  try {
    const items = await listSyncQueue(tenantId);
    const eligible = items.filter(
      (i) =>
        i.status === "pending" ||
        i.status === "syncing" ||
        (options?.includeFailed && i.status === "failed")
    );

    for (const item of eligible) {
      await updateSyncItem(item.idempotency_key, {
        status: "syncing",
        last_error: null,
      });

      const res = await processSingleItem(item);

      if (res.outcome === "synced") {
        await deleteSyncItem(item.idempotency_key);
        synced += 1;
      } else if (res.outcome === "network_down") {
        await updateSyncItem(item.idempotency_key, {
          status: "pending",
          retry_count: item.retry_count + 1,
          last_error: res.error || "Koneksi terputus.",
        });
        break;
      } else if (res.outcome === "conflict") {
        await updateSyncItem(item.idempotency_key, {
          status: "conflict",
          retry_count: item.retry_count + 1,
          last_error: res.error || "Konflik data dengan server.",
        });
        conflicts += 1;
      } else {
        await updateSyncItem(item.idempotency_key, {
          status: "failed",
          retry_count: item.retry_count + 1,
          last_error: res.error || "Gagal menyinkronkan data.",
        });
        failed += 1;
      }
    }

    const left = await listSyncQueue(tenantId);
    return { synced, failed, conflicts, remaining: left.length };
  } finally {
    inFlight = false;
    emitSyncStateChanged();
  }
}

export async function exportSyncQueueAsJson(
  tenantId: string,
  tenantName: string
): Promise<number> {
  const items = await listSyncQueue(tenantId);
  const payload = {
    exported_at: new Date().toISOString(),
    tenant_id: tenantId,
    tenant_name: tenantName,
    total_items: items.length,
    queue: items,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const slug = tenantName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "tenant";
  downloadBlob(
    blob,
    `lavepos-backup-offline-${slug}-${new Date().toISOString().slice(0, 10)}.json`
  );
  return items.length;
}
