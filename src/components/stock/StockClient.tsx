"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownToLine,
  ClipboardCheck,
  FlaskConical,
  History,
  Loader2,
  Package,
  Search,
  Trash2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  HppUnit,
  Ingredient,
  IngredientMovement,
  Product,
  StockMovement,
  StockMovementType,
  StockStatus,
} from "@/types/database";
import { IngredientsPanel } from "@/components/stock/IngredientsPanel";
import { HPP_UNITS } from "@/lib/hpp";
import {
  formatDateTimeID,
  formatRupiah,
  getStockStatus,
  parseRupiahInput,
} from "@/lib/format";
import { STOCK_OPNAME_REASONS } from "@/lib/constants";
import { cn, getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge, StockStatusBadge } from "@/components/ui/Badge";

const MOVEMENT_LABELS: Record<StockMovementType, { label: string; variant: "emerald" | "rose" | "amber" | "teal" }> = {
  in: { label: "Stok Masuk", variant: "emerald" },
  out_sale: { label: "Terjual", variant: "teal" },
  adjust: { label: "Opname", variant: "amber" },
  void_restore: { label: "Retur Batal", variant: "rose" },
};

export function StockClient({
  tenantId,
  canManage,
  initialProducts,
  initialMovements,
  initialIngredients,
  initialIngredientMovements,
}: {
  tenantId: string;
  canManage: boolean;
  initialProducts: Product[];
  initialMovements: StockMovement[];
  initialIngredients: Ingredient[];
  initialIngredientMovements: IngredientMovement[];
}) {
  const router = useRouter();
  const toast = useToast();

  const [tab, setTab] = useState<"ingredients" | "levels" | "history">("ingredients");
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [movements, setMovements] = useState<StockMovement[]>(initialMovements);
  const [ingredients, setIngredients] = useState<Ingredient[]>(initialIngredients);
  const [ingMovements, setIngMovements] = useState<IngredientMovement[]>(initialIngredientMovements);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | StockStatus>("all");

  // Modal state
  const [targetProduct, setTargetProduct] = useState<Product | null>(null);
  const [mode, setMode] = useState<"in" | "adjust" | "remove">("in");
  const [qtyRaw, setQtyRaw] = useState("");
  const [stockUnit, setStockUnit] = useState<HppUnit>("pcs");
  const [costRaw, setCostRaw] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => {
    let aman = 0;
    let menipis = 0;
    let habis = 0;
    let totalAsset = 0;

    for (const p of products) {
      const st = getStockStatus(p.stock_qty, p.low_stock_threshold, p.track_stock);
      if (st === "aman") aman += 1;
      else if (st === "menipis") menipis += 1;
      else if (st === "habis") habis += 1;
      totalAsset += Math.max(0, p.stock_qty) * p.cost_price;
    }

    return { aman, menipis, habis, totalAsset };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const st = getStockStatus(p.stock_qty, p.low_stock_threshold, p.track_stock);
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [products, search, statusFilter]);

  const openModal = (product: Product, action: "in" | "adjust" | "remove") => {
    setTargetProduct(product);
    setMode(action);
    setStockUnit(product.stock_unit || "pcs");
    if (action === "in") {
      setQtyRaw("10");
      setCostRaw(
        product.cost_price > 0
          ? new Intl.NumberFormat("id-ID").format(product.cost_price)
          : ""
      );
      setReason("Kulakan / restok supplier");
    } else if (action === "remove") {
      setQtyRaw(product.stock_qty > 0 ? "1" : "0");
      setCostRaw("");
      setReason("Barang rusak / kedaluwarsa");
    } else {
      setQtyRaw(String(product.stock_qty));
      setCostRaw("");
      setReason(STOCK_OPNAME_REASONS[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetProduct) return;

    const rawQty = Number.parseInt(qtyRaw, 10);
    if (Number.isNaN(rawQty)) {
      toast.error("Masukkan angka jumlah stok yang valid.");
      return;
    }

    let rpcType: "in" | "adjust" = "adjust";
    let rpcQty = rawQty;

    if (mode === "in") {
      if (rawQty <= 0) {
        toast.error("Jumlah stok masuk minimal 1.");
        return;
      }
      rpcType = "in";
      rpcQty = rawQty;
    } else if (mode === "remove") {
      if (rawQty <= 0) {
        toast.error("Jumlah stok yang dikurangi/dihapus minimal 1.");
        return;
      }
      if (rawQty > targetProduct.stock_qty) {
        toast.error(
          `Jumlah melebihi stok tersedia (${targetProduct.stock_qty} pcs).`
        );
        return;
      }
      rpcType = "adjust";
      rpcQty = Math.max(0, targetProduct.stock_qty - rawQty);
    } else {
      if (rawQty < 0) {
        toast.error("Jumlah stok fisik tidak boleh negatif.");
        return;
      }
      rpcType = "adjust";
      rpcQty = rawQty;
    }

    const unitCost = mode === "in" && costRaw ? parseRupiahInput(costRaw) : null;

    setSaving(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("adjust_product_stock", {
        p_tenant_id: tenantId,
        p_product_id: targetProduct.id,
        p_type: rpcType,
        p_qty: rpcQty,
        p_unit_cost: unitCost,
        p_reason: reason.trim() || null,
        p_stock_unit: mode === "in" ? stockUnit : null,
      });

      if (error) throw error;

      const res = data as {
        product_id: string;
        qty_before: number;
        qty_after: number;
        qty_delta: number;
        stock_unit?: HppUnit;
      };

      setProducts((prev) =>
        prev.map((p) =>
          p.id === targetProduct.id
            ? {
                ...p,
                stock_qty: res.qty_after,
                stock_unit: res.stock_unit ?? (mode === "in" ? stockUnit : p.stock_unit),
                cost_price:
                  mode === "in" && unitCost !== null ? unitCost : p.cost_price,
              }
            : p
        )
      );

      setMovements((prev) => [
        {
          id: `temp-${Date.now()}`,
          tenant_id: tenantId,
          product_id: targetProduct.id,
          type: rpcType,
          qty_delta: res.qty_delta,
          qty_before: res.qty_before,
          qty_after: res.qty_after,
          unit_cost: unitCost ?? targetProduct.cost_price,
          reference_type: mode === "in" ? "restock" : "opname",
          reference_id: null,
          reason: reason.trim() || null,
          created_by: null,
          created_at: new Date().toISOString(),
          products: {
            id: targetProduct.id,
            name: targetProduct.name,
            sku: targetProduct.sku,
          },
        },
        ...prev,
      ]);

      toast.success(
        mode === "in"
          ? "Stok masuk tercatat"
          : mode === "remove"
          ? "Stok berhasil dikurangi"
          : "Stok opname tersimpan",
        `${targetProduct.name}: ${res.qty_before} → ${res.qty_after} pcs`
      );
      setTargetProduct(null);
      router.refresh();
    } catch (err) {
      toast.error("Gagal memperbarui stok", getReadableErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Manajemen Stok
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Catat barang masuk (kulakan), stok otomatis terjual, dan stok opname cepat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === "levels" && canManage && products.length > 0 && (
            <button
              type="button"
              onClick={() => openModal(products[0], "in")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-3.5 py-2.5 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              Input Stok Produk
            </button>
          )}

          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-soft">
            <button
              type="button"
              onClick={() => setTab("ingredients")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition",
                tab === "ingredients"
                  ? "bg-navy-900 text-white"
                  : "text-slate-600 hover:bg-navy-50"
              )}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Bahan Baku
            </button>
            <button
              type="button"
              onClick={() => setTab("levels")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition",
                tab === "levels"
                  ? "bg-navy-900 text-white"
                  : "text-slate-600 hover:bg-navy-50"
              )}
            >
              <Package className="h-3.5 w-3.5" />
              Stok Produk
            </button>
            <button
              type="button"
              onClick={() => setTab("history")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition",
                tab === "history"
                  ? "bg-navy-900 text-white"
                  : "text-slate-600 hover:bg-navy-50"
              )}
            >
              <History className="h-3.5 w-3.5" />
              Riwayat Produk
            </button>
          </div>
        </div>
      </div>

      {tab === "ingredients" ? (
        <IngredientsPanel
          tenantId={tenantId}
          canManage={canManage}
          ingredients={ingredients}
          setIngredients={setIngredients}
          movements={ingMovements}
          setMovements={setIngMovements}
        />
      ) : (
        <>
          {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">Stok Aman</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-navy-700">
            {summary.aman}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">Perlu Kulakan</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-accent-600">
            {summary.menipis}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">Stok Habis</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-rose-600">
            {summary.habis}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">Nilai Stok (HPP)</p>
          <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900 sm:text-xl">
            {formatRupiah(summary.totalAsset)}
          </p>
        </div>
      </div>

      {tab === "levels" ? (
        <>
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari produk atau SKU..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "all", label: "Semua" },
                  { id: "habis", label: `Habis (${summary.habis})` },
                  { id: "menipis", label: `Menipis (${summary.menipis})` },
                  { id: "aman", label: `Aman (${summary.aman})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-bold transition",
                    statusFilter === f.id
                      ? "bg-navy-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-navy-50"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[660px] text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5">Produk</th>
                    <th className="px-4 py-3.5 text-center">Status</th>
                    <th className="px-4 py-3.5 text-right">Stok Fisik</th>
                    <th className="px-4 py-3.5 text-right">Batas Min.</th>
                    <th className="px-4 py-3.5 text-right">HPP / Unit</th>
                    {canManage && (
                      <th className="px-4 py-3.5 text-right">Aksi Cepat</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManage ? 6 : 5}
                        className="px-4 py-12 text-center text-sm text-slate-500"
                      >
                        Tidak ada produk pada filter ini.
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((p) => {
                      const status = getStockStatus(
                        p.stock_qty,
                        p.low_stock_threshold,
                        p.track_stock
                      );
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5">
                            <p className="font-bold text-slate-900">{p.name}</p>
                            <p className="text-xs text-slate-400">
                              {p.sku || "Tanpa SKU"}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <StockStatusBadge status={status} />
                          </td>
                          <td className="px-4 py-3.5 text-right text-base font-extrabold tabular-nums text-slate-900">
                            {p.stock_qty}{" "}
                            <span className="text-xs font-semibold text-slate-400">
                              {p.stock_unit || "pcs"}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-slate-500">
                            {p.low_stock_threshold}
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums text-slate-600">
                            {formatRupiah(p.cost_price)}
                            <span className="text-[11px] text-slate-400">
                              {" "}
                              / {p.stock_unit || "pcs"}
                            </span>
                          </td>
                          {canManage && (
                            <td className="px-4 py-3.5 text-right">
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openModal(p, "in")}
                                  className="inline-flex items-center gap-1 rounded-xl bg-accent-50 px-3 py-1.5 text-xs font-bold text-accent-700 hover:bg-accent-100"
                                >
                                  <ArrowDownToLine className="h-3.5 w-3.5" />
                                  Masuk
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openModal(p, "adjust")}
                                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                >
                                  <ClipboardCheck className="h-3.5 w-3.5" />
                                  Opname
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openModal(p, "remove")}
                                  disabled={p.stock_qty <= 0}
                                  title="Kurangi atau hapus stok"
                                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Hapus
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Waktu</th>
                  <th className="px-4 py-3.5">Produk</th>
                  <th className="px-4 py-3.5">Jenis</th>
                  <th className="px-4 py-3.5 text-right">Perubahan</th>
                  <th className="px-4 py-3.5 text-right">Stok Akhir</th>
                  <th className="px-4 py-3.5">Alasan / Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-12 text-center text-sm text-slate-500"
                    >
                      Belum ada mutasi stok tercatat.
                    </td>
                  </tr>
                ) : (
                  movements.map((mv) => {
                    const meta = MOVEMENT_LABELS[mv.type];
                    return (
                      <tr key={mv.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 text-xs tabular-nums text-slate-500">
                          {formatDateTimeID(mv.created_at)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {mv.products?.name ?? "Produk"}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        </td>
                        <td
                          className={cn(
                            "px-4 py-3 text-right font-extrabold tabular-nums",
                            mv.qty_delta > 0
                              ? "text-emerald-600"
                              : mv.qty_delta < 0
                              ? "text-rose-600"
                              : "text-slate-500"
                          )}
                        >
                          {mv.qty_delta > 0 ? `+${mv.qty_delta}` : mv.qty_delta}
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-800">
                          {mv.qty_after}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {mv.reason || "-"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* Stock In / Opname Modal */}
      <Modal
        open={Boolean(targetProduct)}
        onClose={() => setTargetProduct(null)}
        title={
          mode === "in"
            ? "Catat Stok Masuk (Kulakan)"
            : mode === "remove"
            ? "Kurangi / Hapus Stok"
            : "Stok Opname Cepat"
        }
        subtitle={
          targetProduct
            ? `${targetProduct.name} · Stok sekarang: ${targetProduct.stock_qty} pcs`
            : undefined
        }
        size="sm"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {targetProduct && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Pilih Produk
              </label>
              <select
                value={targetProduct.id}
                onChange={(e) => {
                  const found = products.find((p) => p.id === e.target.value);
                  if (found) openModal(found, mode);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-navy-900 outline-none focus:border-navy-600 focus:bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Stok: {p.stock_qty} {p.stock_unit || "pcs"})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {mode === "in"
                  ? `Jumlah Barang Masuk (${stockUnit})`
                  : mode === "remove"
                  ? `Jumlah Dihapus / Dikurangi (${stockUnit})`
                  : `Jumlah Stok Fisik (${stockUnit})`}
              </label>
              <input
                type="number"
                required
                min={mode === "in" || mode === "remove" ? 1 : 0}
                max={
                  mode === "remove" && targetProduct
                    ? targetProduct.stock_qty
                    : undefined
                }
                value={qtyRaw}
                onChange={(e) => setQtyRaw(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-base font-bold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>

            {mode === "in" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Satuan Beli
                </label>
                <select
                  value={stockUnit}
                  onChange={(e) => setStockUnit(e.target.value as HppUnit)}
                  className="w-full rounded-xl border border-navy-200 bg-navy-50/50 px-3 py-2.5 text-sm font-bold text-navy-900 outline-none focus:border-navy-600 focus:bg-white"
                >
                  {HPP_UNITS.map((u) => (
                    <option key={u.value} value={u.value}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            {mode === "remove" && targetProduct && targetProduct.stock_qty > 0 && (
              <button
                type="button"
                onClick={() => setQtyRaw(String(targetProduct.stock_qty))}
                className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
              >
                Kosongkan semua stok ({targetProduct.stock_qty} {stockUnit} → 0)
              </button>
            )}
            {targetProduct && qtyRaw !== "" && !Number.isNaN(Number(qtyRaw)) && (
              <p
                className={cn(
                  "mt-1 text-xs font-medium tabular-nums",
                  mode === "remove" ? "text-rose-600" : "text-navy-800"
                )}
              >
                {mode === "in"
                  ? `Stok menjadi: ${targetProduct.stock_qty + Math.max(0, Number(qtyRaw))} ${stockUnit}`
                  : mode === "remove"
                  ? `Sisa stok menjadi: ${Math.max(0, targetProduct.stock_qty - Math.max(0, Number(qtyRaw)))} ${stockUnit}`
                  : `Selisih tercatat: ${Number(qtyRaw) - targetProduct.stock_qty >= 0 ? "+" : ""}${Number(qtyRaw) - targetProduct.stock_qty} ${stockUnit}`}
              </p>
            )}
          </div>

          {mode === "in" && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Harga Beli / HPP per {stockUnit} (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={costRaw}
                onChange={(e) => {
                  const n = parseRupiahInput(e.target.value);
                  setCostRaw(n > 0 ? new Intl.NumberFormat("id-ID").format(n) : "");
                }}
                placeholder={`Contoh harga per 1 ${stockUnit}`}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Alasan / Catatan
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Tulis alasan singkat..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
            {(mode === "adjust" || mode === "remove") && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {STOCK_OPNAME_REASONS.slice(0, 4).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200"
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setTargetProduct(null)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className={cn(
                "inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60",
                mode === "remove"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-accent-500 shadow-orange hover:bg-accent-600"
              )}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "remove" ? "Hapus / Kurangi Stok" : "Simpan"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
