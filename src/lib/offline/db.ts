"use client";

import type { Category, Customer, Product, Tenant } from "@/types/database";

/**
 * Wrapper IndexedDB terstruktur (zero-dependency) untuk mode offline LavePOS.
 * Seluruh data dipartisi berdasarkan `tenant_id` agar aman untuk multi-tenant.
 */

const DB_NAME = "lavepos_offline_v1";
const DB_VERSION = 1;

export const STORE_CATALOG = "catalog_cache";
export const STORE_QUEUE = "sync_queue";

export type SyncEntityType = "pos_transaction" | "product_barcode";
export type SyncItemStatus = "pending" | "syncing" | "failed" | "conflict";

export interface OfflineCatalogRecord {
  tenant_id: string;
  tenant: Tenant;
  categories: Category[];
  products: Product[];
  customers: Customer[];
  /** Peta lookup cepat: barcode/sku lowercase -> product.id */
  barcode_map: Record<string, string>;
  updated_at: string;
}

export interface OfflineTransactionPayload {
  items: Array<{ product_id: string; qty: number; name: string; price: number }>;
  payment_method: "cash" | "qris" | "transfer" | "debit";
  cash_received: number;
  discount_type: "amount" | "percent" | null;
  discount_value: number;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  shift_id: string | null;
  notes: string | null;
}

export interface OfflineBarcodePayload {
  product_id: string;
  product_name: string;
  barcode: string;
}

export interface SyncQueueItem {
  idempotency_key: string;
  tenant_id: string;
  user_id: string;
  entity_type: SyncEntityType;
  offline_ref: string;
  payload: OfflineTransactionPayload | OfflineBarcodePayload;
  summary: {
    label: string;
    item_count: number;
    total_amount: number;
    payment_method?: string;
    customer_name?: string | null;
  };
  status: SyncItemStatus;
  retry_count: number;
  last_error: string | null;
  synced_invoice_number?: string | null;
  created_at: string;
  updated_at: string;
}

export const SYNC_STATE_EVENT = "lavepos:sync-state-changed";

export function emitSyncStateChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SYNC_STATE_EVENT));
  }
}

function isIndexedDbSupported(): boolean {
  return typeof window !== "undefined" && "indexedDB" in window;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  if (!isIndexedDbSupported()) {
    return Promise.reject(new Error("IndexedDB tidak tersedia."));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORE_CATALOG)) {
        db.createObjectStore(STORE_CATALOG, { keyPath: "tenant_id" });
      }

      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        const queueStore = db.createObjectStore(STORE_QUEUE, {
          keyPath: "idempotency_key",
        });
        queueStore.createIndex("by_tenant", "tenant_id", { unique: false });
        queueStore.createIndex("by_status", "status", { unique: false });
        queueStore.createIndex("by_created", "created_at", { unique: false });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error("Gagal membuka penyimpanan offline."));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getTenantCatalog(
  tenantId: string
): Promise<OfflineCatalogRecord | null> {
  if (!isIndexedDbSupported() || !tenantId) return null;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_CATALOG, "readonly");
    const res = await reqToPromise<OfflineCatalogRecord | undefined>(
      tx.objectStore(STORE_CATALOG).get(tenantId)
    );
    return res ?? null;
  } catch {
    return null;
  }
}

export async function saveTenantCatalog(
  record: OfflineCatalogRecord
): Promise<void> {
  if (!isIndexedDbSupported() || !record.tenant_id) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_CATALOG, "readwrite");
    await reqToPromise(tx.objectStore(STORE_CATALOG).put(record));
  } catch {
    // Abaikan bila quota penuh atau mode privat ketat
  }
}

export async function enqueueSyncItem(item: SyncQueueItem): Promise<void> {
  if (!isIndexedDbSupported()) {
    throw new Error("Browser ini tidak mendukung penyimpanan transaksi offline (IndexedDB).");
  }
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_QUEUE, "readwrite");
  await reqToPromise(tx.objectStore(STORE_QUEUE).put(item));
  emitSyncStateChanged();
}

export async function listSyncQueue(tenantId: string): Promise<SyncQueueItem[]> {
  if (!isIndexedDbSupported() || !tenantId) return [];
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_QUEUE, "readonly");
    const index = tx.objectStore(STORE_QUEUE).index("by_tenant");
    const items = await reqToPromise<SyncQueueItem[]>(index.getAll(tenantId));
    return (items ?? []).sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    );
  } catch {
    return [];
  }
}

export async function updateSyncItem(
  idempotencyKey: string,
  patch: Partial<SyncQueueItem>
): Promise<SyncQueueItem | null> {
  if (!isIndexedDbSupported()) return null;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    const store = tx.objectStore(STORE_QUEUE);
    const existing = await reqToPromise<SyncQueueItem | undefined>(
      store.get(idempotencyKey)
    );
    if (!existing) return null;
    const updated: SyncQueueItem = {
      ...existing,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    await reqToPromise(store.put(updated));
    emitSyncStateChanged();
    return updated;
  } catch {
    return null;
  }
}

export async function deleteSyncItem(idempotencyKey: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    await reqToPromise(tx.objectStore(STORE_QUEUE).delete(idempotencyKey));
    emitSyncStateChanged();
  } catch {
    // Abaikan error
  }
}

/**
 * Membersihkan cache katalog offline milik tenant tertentu saat logout / ganti tenant.
 * Catatan: jika masih ada antrean transaksi belum tersinkronisasi, antrean tetap
 * bisa dibersihkan hanya jika `includeQueue = true`.
 */
export async function clearTenantOfflineData(
  tenantId: string,
  includeQueue = false
): Promise<void> {
  if (!isIndexedDbSupported() || !tenantId) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(
      includeQueue ? [STORE_CATALOG, STORE_QUEUE] : [STORE_CATALOG],
      "readwrite"
    );
    await reqToPromise(tx.objectStore(STORE_CATALOG).delete(tenantId));

    if (includeQueue) {
      const store = tx.objectStore(STORE_QUEUE);
      const items = await reqToPromise<SyncQueueItem[]>(
        store.index("by_tenant").getAll(tenantId)
      );
      for (const item of items ?? []) {
        await reqToPromise(store.delete(item.idempotency_key));
      }
    }
    emitSyncStateChanged();
  } catch {
    // Abaikan error cleanup
  }
}

export async function clearAllOfflineCatalogs(): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_CATALOG, "readwrite");
    await reqToPromise(tx.objectStore(STORE_CATALOG).clear());
  } catch {
    // Abaikan error cleanup
  }
}
