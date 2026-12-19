"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownToLine,
  FlaskConical,
  History,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  Ingredient,
  IngredientMovement,
  PurchaseUnit,
} from "@/types/database";
import {
  convertToBaseUnit,
  formatBaseQty,
  formatUnitCost,
  previewWeightedAverageCost,
  PURCHASE_UNITS,
} from "@/lib/ingredients";
import {
  formatDateTimeID,
  formatRupiah,
  getStockStatus,
  parseRupiahInput,
} from "@/lib/format";
import { cn, getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge, StockStatusBadge } from "@/components/ui/Badge";

export function IngredientsPanel({
  tenantId,
  canManage,
  ingredients,
  setIngredients,
  movements,
  setMovements,
}: {
  tenantId: string;
  canManage: boolean;
  ingredients: Ingredient[];
  setIngredients: React.Dispatch<React.SetStateAction<Ingredient[]>>;
  movements: IngredientMovement[];
  setMovements: React.Dispatch<React.SetStateAction<IngredientMovement[]>>;
}) {
  const router = useRouter();
  const toast = useToast();

  const [subTab, setSubTab] = useState<"list" | "history">("list");
  const [search, setSearch] = useState("");

  // Modal Input / Tambah Bahan Baku
  const [inputOpen, setInputOpen] = useState(false);
  const [name, setName] = useState("");
  const [purchaseQtyRaw, setPurchaseQtyRaw] = useState("");
  const [purchaseUnit, setPurchaseUnit] = useState<PurchaseUnit>("kg");
  const [totalPriceRaw, setTotalPriceRaw] = useState("");
  const [lowThresholdRaw, setLowThresholdRaw] = useState("");
  const [reason, setReason] = useState("Kulakan bahan baku");
  const [saving, setSaving] = useState(false);

  // Modal Kurangi / Hapus Stok Bahan Baku
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);
  const [reduceQtyRaw, setReduceQtyRaw] = useState("");
  const [reduceReason, setReduceReason] = useState("Pemakaian dapur / rusak");
  const [adjusting, setAdjusting] = useState(false);

  const matchedExisting = useMemo(() => {
    const clean = name.trim().toLowerCase();
    if (!clean) return null;
    return (
      ingredients.find((i) => i.name.trim().toLowerCase() === clean) ?? null
    );
  }, [ingredients, name]);

  const parsedQty = Number(purchaseQtyRaw.replace(",", ".")) || 0;
  const parsedPrice = parseRupiahInput(totalPriceRaw);
  const converted = useMemo(
    () => convertToBaseUnit(parsedQty, purchaseUnit),
    [parsedQty, purchaseUnit]
  );

  const wacPreview = useMemo(() => {
    if (converted.baseQty <= 0 || parsedPrice <= 0) return null;
    return previewWeightedAverageCost({
      existingQty: matchedExisting ? Number(matchedExisting.stock_qty) : 0,
      existingUnitCost: matchedExisting ? Number(matchedExisting.unit_cost) : 0,
      addedBaseQty: converted.baseQty,
      totalPrice: parsedPrice,
    });
  }, [matchedExisting, converted.baseQty, parsedPrice]);

  const unitMismatch =
    matchedExisting !== null && matchedExisting.base_unit !== converted.baseUnit;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ingredients;
    return ingredients.filter((i) => i.name.toLowerCase().includes(q));
  }, [ingredients, search]);

  const totalInventoryValue = useMemo(
    () =>
      ingredients.reduce(
        (sum, i) => sum + Number(i.stock_qty || 0) * Number(i.unit_cost || 0),
        0
      ),
    [ingredients]
  );

  const openInputModal = (preset?: Ingredient) => {
    if (preset) {
      setName(preset.name);
      setPurchaseUnit(
        preset.base_unit === "g"
          ? "kg"
          : preset.base_unit === "ml"
          ? "liter"
          : "pcs"
      );
      setLowThresholdRaw(
        preset.low_stock_threshold > 0
          ? String(preset.low_stock_threshold)
          : ""
      );
    } else {
      setName("");
      setPurchaseUnit("kg");
      setLowThresholdRaw("");
    }
    setPurchaseQtyRaw("");
    setTotalPriceRaw("");
    setReason("Kulakan bahan baku");
    setInputOpen(true);
  };

  const handleSaveInput = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Nama bahan baku tidak boleh kosong.");
      return;
    }
    if (parsedQty <= 0) {
      toast.error("Berat / jumlah beli harus lebih dari 0.");
      return;
    }
    if (parsedPrice <= 0) {
      toast.error("Total harga beli harus lebih dari Rp 0.");
      return;
    }
    if (unitMismatch) {
      toast.error(
        `Satuan tidak cocok dengan "${matchedExisting?.name}"`,
        `Bahan ini terdaftar dalam satuan dasar "${matchedExisting?.base_unit}".`
      );
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("upsert_ingredient_stock", {
        p_tenant_id: tenantId,
        p_name: name.trim(),
        p_purchase_qty: parsedQty,
        p_purchase_unit: purchaseUnit,
        p_total_price: parsedPrice,
        p_low_stock_threshold: lowThresholdRaw.trim()
          ? Math.max(0, Number(lowThresholdRaw) || 0)
          : null,
        p_reason: reason.trim() || null,
      });

      if (error) throw error;

      const res = data as {
        ingredient_id: string;
        name: string;
        base_unit: "g" | "ml" | "pcs";
        qty_before: number;
        qty_after: number;
        qty_delta: number;
        unit_cost_before: number;
        unit_cost_after: number;
      };

      setIngredients((prev) => {
        const exists = prev.some((i) => i.id === res.ingredient_id);
        const updated: Ingredient = {
          id: res.ingredient_id,
          tenant_id: tenantId,
          name: res.name,
          base_unit: res.base_unit,
          stock_qty: Number(res.qty_after),
          unit_cost: Number(res.unit_cost_after),
          low_stock_threshold: lowThresholdRaw.trim()
            ? Math.max(0, Number(lowThresholdRaw) || 0)
            : matchedExisting?.low_stock_threshold ?? 0,
          created_at: matchedExisting?.created_at ?? new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        if (exists) {
          return prev.map((i) => (i.id === res.ingredient_id ? updated : i));
        }
        return [...prev, updated].sort((a, b) => a.name.localeCompare(b.name));
      });

      setMovements((prev) => [
        {
          id: `temp-${Date.now()}`,
          tenant_id: tenantId,
          ingredient_id: res.ingredient_id,
          type: "in",
          purchase_qty: parsedQty,
          purchase_unit: purchaseUnit,
          total_price: parsedPrice,
          qty_delta: Number(res.qty_delta),
          qty_before: Number(res.qty_before),
          qty_after: Number(res.qty_after),
          unit_cost_before: Number(res.unit_cost_before),
          unit_cost_after: Number(res.unit_cost_after),
          reason: reason.trim() || "Kulakan bahan baku",
          created_at: new Date().toISOString(),
          ingredients: {
            id: res.ingredient_id,
            name: res.name,
            base_unit: res.base_unit,
          },
        },
        ...prev,
      ]);

      toast.success(
        `Stok "${res.name}" tersimpan!`,
        `Total: ${formatBaseQty(res.qty_after, res.base_unit)} · ${formatUnitCost(
          res.unit_cost_after,
          res.base_unit
        )}`
      );
      setInputOpen(false);
      router.refresh();
    } catch (err) {
      toast.error("Gagal menyimpan bahan baku", getReadableErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReduceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;

    const reduceQty = Number(reduceQtyRaw.replace(",", ".")) || 0;
    if (reduceQty <= 0) {
      toast.error("Jumlah yang dikurangi harus lebih dari 0.");
      return;
    }
    if (reduceQty > Number(adjustTarget.stock_qty)) {
      toast.error(
        `Jumlah melebihi sisa stok (${formatBaseQty(
          adjustTarget.stock_qty,
          adjustTarget.base_unit
        )}).`
      );
      return;
    }

    const newQty = Math.max(0, Number(adjustTarget.stock_qty) - reduceQty);
    setAdjusting(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("adjust_ingredient_stock", {
        p_tenant_id: tenantId,
        p_ingredient_id: adjustTarget.id,
        p_new_qty: newQty,
        p_reason: reduceReason.trim() || "Pengurangan stok bahan baku",
      });
      if (error) throw error;

      setIngredients((prev) =>
        prev.map((i) =>
          i.id === adjustTarget.id ? { ...i, stock_qty: newQty } : i
        )
      );
      setMovements((prev) => [
        {
          id: `temp-adj-${Date.now()}`,
          tenant_id: tenantId,
          ingredient_id: adjustTarget.id,
          type: "out",
          purchase_qty: null,
          purchase_unit: null,
          total_price: null,
          qty_delta: -reduceQty,
          qty_before: Number(adjustTarget.stock_qty),
          qty_after: newQty,
          unit_cost_before: Number(adjustTarget.unit_cost),
          unit_cost_after: Number(adjustTarget.unit_cost),
          reason: reduceReason.trim() || "Pengurangan stok bahan baku",
          created_at: new Date().toISOString(),
          ingredients: {
            id: adjustTarget.id,
            name: adjustTarget.name,
            base_unit: adjustTarget.base_unit,
          },
        },
        ...prev,
      ]);

      toast.success(
        `Stok "${adjustTarget.name}" dikurangi`,
        `Sisa: ${formatBaseQty(newQty, adjustTarget.base_unit)}`
      );
      setAdjustTarget(null);
      router.refresh();
    } catch (err) {
      toast.error("Gagal mengurangi stok", getReadableErrorMessage(err));
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Summary & Actions */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">
            Jenis Bahan Baku
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-navy-900">
            {ingredients.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">
            Total Nilai Bahan Baku
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-navy-900">
            {formatRupiah(totalInventoryValue)}
          </p>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-accent-200/80 bg-accent-50/70 p-4">
          <div className="text-xs text-accent-900">
            <p className="font-bold">Konversi &amp; WAC Otomatis</p>
            <p className="mt-0.5 text-[11px] text-accent-800/80">
              <code>kg → g</code>, <code>liter → ml</code> &amp; rata-rata tertimbang.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => openInputModal()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent-500 px-3.5 py-2.5 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
            >
              <Plus className="h-4 w-4" />
              Input Bahan
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs & Search */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama bahan baku..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-navy-600 focus:bg-white"
          />
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => setSubTab("list")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
              subTab === "list"
                ? "bg-navy-900 text-white"
                : "text-slate-600 hover:bg-white"
            )}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Daftar Bahan
          </button>
          <button
            type="button"
            onClick={() => setSubTab("history")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
              subTab === "history"
                ? "bg-navy-900 text-white"
                : "text-slate-600 hover:bg-white"
            )}
          >
            <History className="h-3.5 w-3.5" />
            Riwayat Beli
          </button>
        </div>
      </div>

      {subTab === "list" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Bahan Baku</th>
                  <th className="px-4 py-3.5 text-center">Status</th>
                  <th className="px-4 py-3.5 text-right">Sisa Stok (Dasar)</th>
                  <th className="px-4 py-3.5 text-right">Harga / Satuan Dasar</th>
                  <th className="px-4 py-3.5 text-right">Nilai Stok</th>
                  {canManage && (
                    <th className="px-4 py-3.5 text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canManage ? 6 : 5}
                      className="px-4 py-12 text-center text-sm text-slate-500"
                    >
                      Belum ada bahan baku tercatat. Klik{" "}
                      <strong>Input Bahan</strong> untuk mulai menambahkan.
                    </td>
                  </tr>
                ) : (
                  filtered.map((ing) => {
                    const status = getStockStatus(
                      Number(ing.stock_qty),
                      Number(ing.low_stock_threshold),
                      true
                    );
                    const val =
                      Number(ing.stock_qty || 0) * Number(ing.unit_cost || 0);

                    return (
                      <tr key={ing.id} className="hover:bg-navy-50/30">
                        <td className="px-4 py-3.5">
                          <p className="font-bold text-navy-900">{ing.name}</p>
                          <p className="text-[11px] text-slate-400">
                            Satuan dasar: <strong>{ing.base_unit}</strong>
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <StockStatusBadge status={status} />
                        </td>
                        <td className="px-4 py-3.5 text-right font-extrabold tabular-nums text-navy-900">
                          {formatBaseQty(ing.stock_qty, ing.base_unit)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold tabular-nums text-accent-700">
                          {formatUnitCost(ing.unit_cost, ing.base_unit)}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-slate-600">
                          {formatRupiah(val)}
                        </td>
                        {canManage && (
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => openInputModal(ing)}
                                className="inline-flex items-center gap-1 rounded-xl bg-accent-50 px-3 py-1.5 text-xs font-bold text-accent-700 hover:bg-accent-100"
                              >
                                <ArrowDownToLine className="h-3.5 w-3.5" />
                                Tambah
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustTarget(ing);
                                  setReduceQtyRaw("");
                                  setReduceReason("Pemakaian dapur / rusak");
                                }}
                                disabled={Number(ing.stock_qty) <= 0}
                                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Kurangi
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
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Waktu</th>
                  <th className="px-4 py-3.5">Bahan</th>
                  <th className="px-4 py-3.5">Pembelian / Jenis</th>
                  <th className="px-4 py-3.5 text-right">Perubahan</th>
                  <th className="px-4 py-3.5 text-right">Unit Cost (WAC)</th>
                  <th className="px-4 py-3.5">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-12 text-center text-sm text-slate-500"
                    >
                      Belum ada riwayat pembelian atau mutasi bahan baku.
                    </td>
                  </tr>
                ) : (
                  movements.map((mv) => {
                    const bu = mv.ingredients?.base_unit ?? "g";
                    return (
                      <tr key={mv.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 text-xs tabular-nums text-slate-500">
                          {formatDateTimeID(mv.created_at)}
                        </td>
                        <td className="px-4 py-3 font-bold text-navy-900">
                          {mv.ingredients?.name ?? "Bahan"}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {mv.type === "in" ? (
                            <div className="space-y-0.5">
                              <Badge variant="navy">
                                Beli {mv.purchase_qty} {mv.purchase_unit}
                              </Badge>
                              {mv.total_price ? (
                                <p className="tabular-nums text-slate-500">
                                  {formatRupiah(mv.total_price)}
                                </p>
                              ) : null}
                            </div>
                          ) : (
                            <Badge variant="rose">Pengurangan</Badge>
                          )}
                        </td>
                        <td
                          className={cn(
                            "px-4 py-3 text-right font-extrabold tabular-nums",
                            mv.qty_delta >= 0
                              ? "text-navy-800"
                              : "text-rose-600"
                          )}
                        >
                          {mv.qty_delta >= 0 ? "+" : ""}
                          {formatBaseQty(mv.qty_delta, bu)}
                        </td>
                        <td className="px-4 py-3 text-right text-xs tabular-nums text-slate-600">
                          {formatUnitCost(mv.unit_cost_after, bu)}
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

      {/* MODAL: Input Bahan Baku + Konversi + Preview WAC */}
      <Modal
        open={inputOpen}
        onClose={() => setInputOpen(false)}
        title={
          matchedExisting
            ? `Tambah Stok · ${matchedExisting.name}`
            : "Input Bahan Baku Baru"
        }
        subtitle="Otomatis konversi ke satuan dasar (g/ml/pcs) & hitung harga rata-rata tertimbang."
        size="md"
      >
        <form onSubmit={handleSaveInput} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-navy-800">
              Nama Bahan Baku
            </label>
            <input
              type="text"
              required
              list="existing-ingredients-list"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Biji Kopi, Daging Ayam, Susu UHT"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-navy-600 focus:bg-white"
            />
            <datalist id="existing-ingredients-list">
              {ingredients.map((i) => (
                <option key={i.id} value={i.name} />
              ))}
            </datalist>
            {matchedExisting && (
              <p className="mt-1 text-[11px] font-medium text-navy-700">
                Bahan sudah ada · Sisa:{" "}
                <strong>
                  {formatBaseQty(
                    matchedExisting.stock_qty,
                    matchedExisting.base_unit
                  )}
                </strong>{" "}
                ·{" "}
                <strong>
                  {formatUnitCost(
                    matchedExisting.unit_cost,
                    matchedExisting.base_unit
                  )}
                </strong>
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                Berat / Jumlah Beli
              </label>
              <input
                type="number"
                required
                min="0.001"
                step="any"
                value={purchaseQtyRaw}
                onChange={(e) => setPurchaseQtyRaw(e.target.value)}
                placeholder="Contoh: 1 atau 2.5"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-navy-800">
                Satuan Beli
              </label>
              <select
                value={purchaseUnit}
                onChange={(e) =>
                  setPurchaseUnit(e.target.value as PurchaseUnit)
                }
                className="w-full rounded-xl border border-navy-200 bg-navy-50/50 px-3 py-2.5 text-sm font-bold text-navy-900 outline-none focus:border-navy-600 focus:bg-white"
              >
                {PURCHASE_UNITS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-navy-800">
              Total Harga Beli (Rp)
            </label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={totalPriceRaw}
              onChange={(e) => {
                const n = parseRupiahInput(e.target.value);
                setTotalPriceRaw(
                  n > 0 ? new Intl.NumberFormat("id-ID").format(n) : ""
                );
              }}
              placeholder="Contoh: 150.000"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-extrabold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
            />
          </div>

          {unitMismatch && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              Satuan beli tidak cocok dengan satuan dasar{" "}
              <strong>{matchedExisting?.base_unit}</strong> milik{" "}
              <strong>{matchedExisting?.name}</strong>.
            </div>
          )}

          {/* Live Conversion + WAC Preview */}
          {wacPreview && !unitMismatch && (
            <div className="space-y-1.5 rounded-2xl border border-navy-200/80 bg-navy-50/70 p-3.5 text-xs text-navy-900">
              <div className="flex justify-between">
                <span className="text-navy-600">Konversi satuan dasar</span>
                <span className="font-bold tabular-nums">
                  {formatBaseQty(converted.baseQty, converted.baseUnit)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-navy-600">Harga beli per {converted.baseUnit}</span>
                <span className="font-bold tabular-nums">
                  {formatUnitCost(wacPreview.incomingUnitCost, converted.baseUnit)}
                </span>
              </div>
              {matchedExisting && (
                <div className="flex justify-between border-t border-navy-200/70 pt-1.5">
                  <span className="font-semibold text-navy-800">
                    Total stok baru
                  </span>
                  <span className="font-extrabold tabular-nums">
                    {formatBaseQty(wacPreview.newQty, converted.baseUnit)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-navy-200/70 pt-1.5 text-sm">
                <span className="font-bold text-accent-700">
                  {matchedExisting ? "Harga rata-rata (WAC)" : "Unit Cost Final"}
                </span>
                <span className="font-extrabold tabular-nums text-accent-700">
                  {formatUnitCost(wacPreview.newUnitCost, converted.baseUnit)}
                </span>
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Batas Menipis ({converted.baseUnit})
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={lowThresholdRaw}
                onChange={(e) => setLowThresholdRaw(e.target.value)}
                placeholder="Opsional"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Catatan / Supplier
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Kulakan pasar / toko"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setInputOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || unitMismatch}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Stok Bahan
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Kurangi / Hapus Stok Bahan Baku */}
      <Modal
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={`Kurangi Stok · ${adjustTarget?.name ?? ""}`}
        subtitle={
          adjustTarget
            ? `Sisa saat ini: ${formatBaseQty(
                adjustTarget.stock_qty,
                adjustTarget.base_unit
              )}`
            : undefined
        }
        size="sm"
      >
        {adjustTarget && (
          <form onSubmit={handleReduceSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Jumlah Dikurangi ({adjustTarget.base_unit})
              </label>
              <input
                type="number"
                required
                min="0.001"
                max={Number(adjustTarget.stock_qty)}
                step="any"
                value={reduceQtyRaw}
                onChange={(e) => setReduceQtyRaw(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-base font-bold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setReduceQtyRaw(String(adjustTarget.stock_qty))}
                className="mt-1.5 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
              >
                Kosongkan semua (
                {formatBaseQty(adjustTarget.stock_qty, adjustTarget.base_unit)}{" "}
                → 0)
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Alasan
              </label>
              <input
                type="text"
                value={reduceReason}
                onChange={(e) => setReduceReason(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={adjusting}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
              >
                {adjusting && <Loader2 className="h-4 w-4 animate-spin" />}
                Kurangi Stok
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
