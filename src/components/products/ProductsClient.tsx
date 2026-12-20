"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Calculator,
  FolderPlus,
  ImagePlus,
  Loader2,
  Package,
  Pencil,
  Plus,
  ScanBarcode,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  Category,
  HppMode,
  Ingredient,
  Product,
  ProductRecipe,
} from "@/types/database";
import { formatBaseQty, formatUnitCost } from "@/lib/ingredients";
import {
  formatRupiah,
  getStockStatus,
  parseRupiahInput,
} from "@/lib/format";
import { getColorTagStyle, PRODUCT_COLOR_TAGS } from "@/lib/constants";
import { cn, generateInternalBarcode, getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge, StockStatusBadge } from "@/components/ui/Badge";
import { BarcodeScannerModal } from "@/components/barcode/BarcodeScannerModal";

interface ProductsClientProps {
  tenantId: string;
  canManage: boolean;
  initialCategories: Category[];
  initialProducts: Product[];
  initialIngredients: Ingredient[];
  initialRecipes: ProductRecipe[];
}

interface RecipeDraftRow {
  id: string;
  ingredient_id: string;
  qty_used: string;
}

export function ProductsClient({
  tenantId,
  canManage,
  initialCategories,
  initialProducts,
  initialIngredients,
  initialRecipes,
}: ProductsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [recipes, setRecipes] = useState<ProductRecipe[]>(initialRecipes);
  const stockIngredients = initialIngredients;
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // Product modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [priceRaw, setPriceRaw] = useState("");
  const [costRaw, setCostRaw] = useState("");
  const [lowThresholdRaw, setLowThresholdRaw] = useState("5");
  const [trackStock, setTrackStock] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [colorTag, setColorTag] = useState("emerald");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  // HPP mode: manual vs recipe (Komposisi / Resep dari tabel ingredients)
  const [hppMode, setHppMode] = useState<HppMode>("manual");
  const [recipeRows, setRecipeRows] = useState<RecipeDraftRow[]>([]);

  // Quick category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [savingCat, setSavingCat] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && p.category_id !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, search, categoryFilter]);

  useEffect(() => {
    const incomingBarcode = searchParams.get("barcode")?.trim();
    if (incomingBarcode && canManage) {
      setEditing(null);
      setName("");
      setSku("");
      setBarcode(incomingBarcode);
      setCategoryId(categories[0]?.id ?? "");
      setPriceRaw("");
      setCostRaw("");
      setLowThresholdRaw("5");
      setTrackStock(true);
      setIsActive(true);
      setColorTag("emerald");
      setImageUrl(null);
      setImageFile(null);
      setImagePreview(null);
      setHppMode("manual");
      setRecipeRows([]);
      setModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCreateModal = () => {
    setEditing(null);
    setName("");
    setSku("");
    setBarcode("");
    setCategoryId(categories[0]?.id ?? "");
    setPriceRaw("");
    setCostRaw("");
    setLowThresholdRaw("5");
    setTrackStock(true);
    setIsActive(true);
    setColorTag("emerald");
    setImageUrl(null);
    setImageFile(null);
    setImagePreview(null);
    setHppMode("manual");
    setRecipeRows([]);
    setModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditing(product);
    setName(product.name);
    setSku(product.sku ?? "");
    setBarcode(product.barcode ?? "");
    setCategoryId(product.category_id ?? "");
    setPriceRaw(new Intl.NumberFormat("id-ID").format(product.price));
    setCostRaw(new Intl.NumberFormat("id-ID").format(product.cost_price));
    setLowThresholdRaw(String(product.low_stock_threshold));
    setTrackStock(product.track_stock);
    setIsActive(product.is_active);
    setColorTag(product.color_tag || "emerald");
    setImageUrl(product.image_url ?? null);
    setImageFile(null);
    setImagePreview(product.image_url ?? null);
    const savedRows = recipes
      .filter((r) => r.product_id === product.id)
      .map((r) => ({
        id: r.id,
        ingredient_id: r.ingredient_id,
        qty_used: String(r.qty_used),
      }));
    setHppMode(
      product.hpp_mode === "recipe" || savedRows.length > 0
        ? "recipe"
        : "manual"
    );
    setRecipeRows(savedRows);
    setModalOpen(true);
  };

  const ingredientMap = useMemo(() => {
    const map = new Map<string, Ingredient>();
    for (const ing of stockIngredients) map.set(ing.id, ing);
    return map;
  }, [stockIngredients]);

  const recipeTotalHpp = useMemo(() => {
    const sum = recipeRows.reduce((total, row) => {
      const ing = ingredientMap.get(row.ingredient_id);
      const qty = Number(row.qty_used.replace(",", ".")) || 0;
      if (!ing || qty <= 0) return total;
      return total + qty * Number(ing.unit_cost || 0);
    }, 0);
    return Math.round(sum);
  }, [recipeRows, ingredientMap]);

  const updateRecipeRow = (id: string, patch: Partial<RecipeDraftRow>) => {
    setRecipeRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const addRecipeRow = () => {
    setRecipeRows((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ingredient_id: "",
        qty_used: "",
      },
    ]);
  };

  const removeRecipeRow = (id: string) => {
    setRecipeRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Format gambar tidak didukung", "Gunakan JPG, PNG, atau WebP.");
      e.target.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error("Ukuran gambar terlalu besar", "Maksimal 2 MB per foto menu.");
      e.target.value = "";
      return;
    }

    setImageFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImagePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    setImageFile(null);
    setImagePreview(null);
    setImageUrl(null);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const price = parseRupiahInput(priceRaw);
    if (price < 0) {
      toast.error("Harga jual tidak boleh negatif.");
      return;
    }

    const validRecipeItems =
      hppMode === "recipe"
        ? recipeRows
            .map((r) => ({
              ingredient_id: r.ingredient_id,
              qty_used: Number(r.qty_used.replace(",", ".")) || 0,
            }))
            .filter((r) => r.ingredient_id && r.qty_used > 0)
        : [];

    if (hppMode === "recipe") {
      const hasInvalidQty = recipeRows.some(
        (r) =>
          r.ingredient_id && (Number(r.qty_used.replace(",", ".")) || 0) <= 0
      );
      if (hasInvalidQty) {
        toast.error("Jumlah pemakaian bahan per porsi harus lebih dari 0.");
        return;
      }
    }

    const costPrice =
      hppMode === "recipe" ? recipeTotalHpp : parseRupiahInput(costRaw);
    const lowStockThreshold = Math.max(0, Number.parseInt(lowThresholdRaw, 10) || 0);

    setSaving(true);
    try {
      const supabase = createClient();

      let finalImageUrl = imageUrl;

      // Upload foto menu baru ke Supabase Storage bucket `product-images`
      if (imageFile) {
        const ext = imageFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "jpg";
        const filePath = `${tenantId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

        const { error: uploadError } = await supabase.storage
          .from("product-images")
          .upload(filePath, imageFile, {
            cacheControl: "3600",
            upsert: false,
            contentType: imageFile.type,
          });

        if (uploadError) {
          throw new Error(
            uploadError.message.includes("Bucket not found")
              ? "Bucket penyimpanan gambar belum dibuat. Jalankan migrasi 0003_product_images.sql di Supabase SQL Editor."
              : `Gagal mengunggah gambar: ${uploadError.message}`
          );
        }

        const { data: publicUrlData } = supabase.storage
          .from("product-images")
          .getPublicUrl(filePath);

        finalImageUrl = publicUrlData.publicUrl;
      }

      let savedProduct: Product;

      if (editing) {
        const { data, error } = await supabase
          .from("products")
          .update({
            name: name.trim(),
            sku: sku.trim() || null,
            barcode: barcode.trim() || null,
            category_id: categoryId || null,
            price,
            cost_price: costPrice,
            low_stock_threshold: lowStockThreshold,
            track_stock: trackStock,
            is_active: isActive,
            color_tag: colorTag,
            image_url: finalImageUrl,
            hpp_mode: hppMode,
          })
          .eq("id", editing.id)
          .select("*, categories(id, name, color)")
          .single();

        if (error) throw error;
        savedProduct = data as Product;
      } else {
        const { data, error } = await supabase
          .from("products")
          .insert({
            tenant_id: tenantId,
            name: name.trim(),
            sku: sku.trim() || null,
            barcode: barcode.trim() || null,
            category_id: categoryId || null,
            price,
            cost_price: costPrice,
            stock_qty: 0,
            low_stock_threshold: lowStockThreshold,
            track_stock: trackStock,
            is_active: isActive,
            color_tag: colorTag,
            image_url: finalImageUrl,
            hpp_mode: hppMode,
          })
          .select("*, categories(id, name, color)")
          .single();

        if (error) throw error;
        savedProduct = data as Product;
      }

      // Simpan relasi komposisi / resep ke tabel product_recipes & sinkron HPP di server
      if (hppMode === "recipe") {
        const { data: recipeRes, error: recipeErr } = await supabase.rpc(
          "save_product_recipes",
          {
            p_tenant_id: tenantId,
            p_product_id: savedProduct.id,
            p_items: validRecipeItems,
          }
        );
        if (recipeErr) throw recipeErr;

        const serverHpp = Number(
          (recipeRes as { total_hpp?: number })?.total_hpp ?? costPrice
        );
        savedProduct = { ...savedProduct, cost_price: serverHpp, hpp_mode: "recipe" };

        setRecipes((prev) => [
          ...prev.filter((r) => r.product_id !== savedProduct.id),
          ...validRecipeItems.map((it, idx) => {
            const ing = ingredientMap.get(it.ingredient_id);
            return {
              id: `local-${savedProduct.id}-${idx}`,
              tenant_id: tenantId,
              product_id: savedProduct.id,
              ingredient_id: it.ingredient_id,
              qty_used: it.qty_used,
              ingredients: ing
                ? {
                    id: ing.id,
                    name: ing.name,
                    base_unit: ing.base_unit,
                    unit_cost: ing.unit_cost,
                  }
                : null,
            };
          }),
        ]);
      }

      setProducts((prev) =>
        editing
          ? prev.map((p) => (p.id === editing.id ? savedProduct : p))
          : [savedProduct, ...prev]
      );
      toast.success(
        editing ? "Produk berhasil diperbarui" : "Produk baru ditambahkan"
      );

      setModalOpen(false);
      router.refresh();
    } catch (err) {
      toast.error("Gagal menyimpan produk", getReadableErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!window.confirm(`Hapus produk "${product.name}"? Riwayat transaksi lama tetap aman.`)) {
      return;
    }

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("products")
        .delete()
        .eq("id", product.id);
      if (error) throw error;
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      toast.success(`"${product.name}" dihapus`);
      router.refresh();
    } catch (err) {
      toast.error("Gagal menghapus produk", getReadableErrorMessage(err));
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSavingCat(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("categories")
        .insert({
          tenant_id: tenantId,
          name: newCatName.trim(),
          sort_order: categories.length + 1,
        })
        .select("*")
        .single();
      if (error) throw error;
      const created = data as Category;
      setCategories((prev) => [...prev, created]);
      setCategoryId(created.id);
      setNewCatName("");
      setCatModalOpen(false);
      toast.success(`Kategori "${created.name}" ditambahkan`);
    } catch (err) {
      toast.error("Gagal menambah kategori", getReadableErrorMessage(err));
    } finally {
      setSavingCat(false);
    }
  };

  const previewPrice = parseRupiahInput(priceRaw);
  const previewCost =
    hppMode === "recipe" ? recipeTotalHpp : parseRupiahInput(costRaw);
  const previewMargin =
    previewPrice > 0
      ? Math.round(((previewPrice - previewCost) / previewPrice) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Katalog Produk
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Atur harga jual, HPP (modal), SKU, dan batas stok menipis.
          </p>
        </div>

        {canManage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-soft hover:bg-slate-50 sm:text-sm"
            >
              <FolderPlus className="h-4 w-4 text-slate-500" />
              Kategori
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-4 py-2.5 text-xs font-bold text-white shadow-orange hover:bg-accent-600 sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              Tambah Produk
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama produk atau kode SKU..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-emerald-500 focus:bg-white"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 outline-none focus:border-emerald-500"
        >
          <option value="all">Semua Kategori</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table / Card List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Package className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-slate-800">
              Belum ada produk yang cocok
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan produk pertama Anda agar langsung muncul di kasir.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Produk</th>
                  <th className="px-4 py-3.5">Kategori</th>
                  <th className="px-4 py-3.5 text-right">HPP / Modal</th>
                  <th className="px-4 py-3.5 text-right">Harga Jual</th>
                  <th className="px-4 py-3.5 text-right">Margin</th>
                  <th className="px-4 py-3.5 text-center">Stok</th>
                  {canManage && (
                    <th className="px-4 py-3.5 text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((product) => {
                  const tag = getColorTagStyle(product.color_tag);
                  const status = getStockStatus(
                    product.stock_qty,
                    product.low_stock_threshold,
                    product.track_stock
                  );
                  const marginPct =
                    product.price > 0
                      ? Math.round(
                          ((product.price - product.cost_price) /
                            product.price) *
                            100
                        )
                      : 0;

                  return (
                    <tr
                      key={product.id}
                      className={cn(
                        "transition hover:bg-slate-50/70",
                        !product.is_active && "opacity-60"
                      )}
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          {product.image_url ? (
                            <img
                              src={product.image_url}
                              alt={product.name}
                              className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 object-cover"
                            />
                          ) : (
                            <span
                              className={cn(
                                "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold uppercase",
                                tag.bg,
                                tag.text
                              )}
                            >
                              {product.name.slice(0, 2)}
                            </span>
                          )}
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">
                                {product.name}
                              </span>
                              {!product.is_active && (
                                <Badge variant="slate">Nonaktif</Badge>
                              )}
                            </div>
                            <p className="text-xs text-slate-400">
                              {product.sku || "Tanpa SKU"}
                              {product.barcode ? (
                                <span className="ml-1.5 inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-navy-700">
                                  <ScanBarcode className="h-2.5 w-2.5 text-accent-500" />
                                  {product.barcode}
                                </span>
                              ) : null}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {product.categories?.name ?? "-"}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-slate-600">
                        <div>{formatRupiah(product.cost_price)}</div>
                        {(() => {
                          const count = recipes.filter(
                            (r) => r.product_id === product.id
                          ).length;
                          if (count <= 0) return null;
                          return (
                            <span className="mt-0.5 inline-flex items-center gap-0.5 rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-bold text-navy-700">
                              <Calculator className="h-2.5 w-2.5" />
                              {count} bahan
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold tabular-nums text-slate-900">
                        {formatRupiah(product.price)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums">
                        <span
                          className={cn(
                            "font-semibold",
                            marginPct >= 30
                              ? "text-emerald-600"
                              : marginPct > 0
                              ? "text-amber-600"
                              : "text-rose-600"
                          )}
                        >
                          {marginPct}%
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <StockStatusBadge status={status} />
                          {product.track_stock && (
                            <span className="text-[11px] font-medium tabular-nums text-slate-500">
                              {product.stock_qty} pcs
                            </span>
                          )}
                        </div>
                      </td>
                      {canManage && (
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(product)}
                              title="Edit produk"
                              className="rounded-lg p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(product)}
                              title="Hapus produk"
                              className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Produk" : "Tambah Produk Baru"}
        subtitle="Pastikan HPP diisi agar laporan laba bersih akurat."
        size="lg"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          {/* Upload Foto Menu */}
          <div className="flex items-center gap-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5">
            {imagePreview ? (
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft">
                <img
                  src={imagePreview}
                  alt="Preview menu"
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  aria-label="Hapus foto menu"
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-navy-900/80 text-white hover:bg-rose-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-400">
                <ImagePlus className="h-7 w-7" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-navy-900">
                Foto Menu (Opsional)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                JPG, PNG, atau WebP · Maks. 2 MB. Tampil di layar kasir.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-navy-800">
                  <ImagePlus className="h-3.5 w-3.5" />
                  {imagePreview ? "Ganti Foto" : "Upload Foto"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageSelect}
                    className="sr-only"
                  />
                </label>
                {imagePreview && (
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Hapus
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Produk
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Es Kopi Susu Gula Aren"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kode SKU (Opsional)
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="MNM-001"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm uppercase outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Barcode Barang (Opsional · EAN-13 / UPC / Code-128)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Scan atau ketik kode barcode..."
                  className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm font-bold text-navy-900 outline-none focus:border-accent-500 focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setBarcodeScannerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-navy-800"
                >
                  <ScanBarcode className="h-3.5 w-3.5 text-accent-400" />
                  Scan Kamera
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const generated = generateInternalBarcode();
                    setBarcode(generated);
                    toast.success("Barcode dibuat", generated);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-accent-200 bg-accent-50 px-3.5 py-2.5 text-xs font-bold text-accent-700 hover:bg-accent-100"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Unik per usaha Anda. Bisa discan langsung di Kasir memakai
                scanner USB/Bluetooth maupun kamera HP.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kategori
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
              >
                <option value="">Tanpa kategori</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Harga Jual (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={priceRaw}
                onChange={(e) => {
                  const n = parseRupiahInput(e.target.value);
                  setPriceRaw(n > 0 ? new Intl.NumberFormat("id-ID").format(n) : "");
                }}
                placeholder="18.000"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
              />
            </div>

            {/* Pilihan Mode HPP: Input Langsung vs Komposisi / Resep */}
            <div className="sm:col-span-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-navy-900">
                  Komposisi / Resep &amp; HPP Produk
                </span>
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setHppMode("manual")}
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-[11px] font-bold transition",
                      hppMode === "manual"
                        ? "bg-navy-900 text-white"
                        : "text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    Input Langsung
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHppMode("recipe");
                      if (recipeRows.length === 0) addRecipeRow();
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition",
                      hppMode === "recipe"
                        ? "bg-accent-500 text-white"
                        : "text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    <Calculator className="h-3 w-3" />
                    Komposisi / Resep
                  </button>
                </div>
              </div>

              {hppMode === "manual" ? (
                <input
                  type="text"
                  inputMode="numeric"
                  value={costRaw}
                  onChange={(e) => {
                    const n = parseRupiahInput(e.target.value);
                    setCostRaw(
                      n > 0 ? new Intl.NumberFormat("id-ID").format(n) : ""
                    );
                  }}
                  placeholder="Contoh: 8.000"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold tabular-nums outline-none focus:border-navy-600"
                />
              ) : (
                <div className="space-y-2.5">
                  {stockIngredients.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-accent-300 bg-accent-50/70 p-3 text-xs text-accent-900">
                      Belum ada bahan baku di halaman Stok.{" "}
                      <Link
                        href="/stock"
                        className="font-bold underline hover:text-accent-700"
                      >
                        Input Bahan Baku dulu di menu Stok
                      </Link>{" "}
                      agar otomatis muncul di dropdown ini.
                    </div>
                  ) : (
                    <>
                      <p className="text-[11px] text-slate-500">
                        Pilih bahan baku dari halaman <strong>Stok</strong> lalu
                        isi pemakaian untuk <strong>1 porsi menu</strong> dalam
                        satuan dasar (<code>g</code>, <code>ml</code>, atau{" "}
                        <code>pcs</code>).
                      </p>

                      {recipeRows.map((row, idx) => {
                        const ing = ingredientMap.get(row.ingredient_id);
                        const qty = Number(row.qty_used.replace(",", ".")) || 0;
                        const subtotal =
                          ing && qty > 0
                            ? qty * Number(ing.unit_cost || 0)
                            : 0;

                        return (
                          <div
                            key={row.id}
                            className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2"
                          >
                            <div className="flex items-center gap-2">
                              <select
                                value={row.ingredient_id}
                                onChange={(e) =>
                                  updateRecipeRow(row.id, {
                                    ingredient_id: e.target.value,
                                  })
                                }
                                aria-label={`Pilih bahan #${idx + 1}`}
                                className="min-w-0 flex-1 rounded-lg border border-navy-200 bg-navy-50/50 px-2.5 py-2 text-xs font-semibold text-navy-900 outline-none focus:border-navy-600 focus:bg-white"
                              >
                                <option value="">
                                  -- Pilih Bahan Baku (#{idx + 1}) --
                                </option>
                                {stockIngredients.map((sp) => (
                                  <option key={sp.id} value={sp.id}>
                                    {sp.name} · Sisa:{" "}
                                    {formatBaseQty(sp.stock_qty, sp.base_unit)} ·{" "}
                                    {formatUnitCost(sp.unit_cost, sp.base_unit)}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => removeRecipeRow(row.id)}
                                aria-label="Hapus bahan"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            {ing && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <div className="flex items-center gap-2">
                                  <label className="text-[11px] font-semibold text-slate-500">
                                    Pemakaian / porsi:
                                  </label>
                                  <div className="flex items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                                    <input
                                      type="number"
                                      min="0.001"
                                      step="any"
                                      value={row.qty_used}
                                      onChange={(e) =>
                                        updateRecipeRow(row.id, {
                                          qty_used: e.target.value,
                                        })
                                      }
                                      placeholder="Contoh: 150"
                                      className="w-24 bg-transparent px-2.5 py-1.5 text-xs font-bold tabular-nums outline-none"
                                    />
                                    <span className="border-l border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy-800">
                                      {ing.base_unit}
                                    </span>
                                  </div>
                                </div>

                                <div className="text-right">
                                  <p className="text-[10px] text-slate-400 tabular-nums">
                                    {qty > 0 ? qty : 0} ×{" "}
                                    {formatUnitCost(
                                      ing.unit_cost,
                                      ing.base_unit
                                    )}
                                  </p>
                                  <p className="text-xs font-extrabold tabular-nums text-navy-900">
                                    Subtotal: {formatRupiah(subtotal)}
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      <button
                        type="button"
                        onClick={addRecipeRow}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-navy-300 bg-white px-3 py-2 text-xs font-bold text-navy-800 hover:bg-navy-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Tambah Bahan Baku
                      </button>

                      <div className="flex items-center justify-between rounded-xl bg-navy-900 px-3.5 py-2.5 text-xs text-white">
                        <span className="font-semibold text-navy-100">
                          Total HPP (
                          {
                            recipeRows.filter(
                              (r) =>
                                r.ingredient_id &&
                                (Number(r.qty_used.replace(",", ".")) || 0) > 0
                            ).length
                          }{" "}
                          bahan)
                        </span>
                        <span className="text-sm font-extrabold tabular-nums text-accent-400">
                          {formatRupiah(recipeTotalHpp)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Perbandingan HPP vs Harga Jual (Real-time Margin) */}
          {(previewPrice > 0 || previewCost > 0) && (
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-accent-200 bg-accent-50/70 p-3 text-center text-xs">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Total HPP
                </p>
                <p className="mt-0.5 text-sm font-extrabold tabular-nums text-navy-900">
                  {formatRupiah(previewCost)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Harga Jual
                </p>
                <p className="mt-0.5 text-sm font-extrabold tabular-nums text-navy-900">
                  {formatRupiah(previewPrice)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-accent-700">
                  Untung / Margin
                </p>
                <p
                  className={cn(
                    "mt-0.5 text-sm font-extrabold tabular-nums",
                    previewPrice - previewCost >= 0
                      ? "text-accent-700"
                      : "text-rose-600"
                  )}
                >
                  {formatRupiah(previewPrice - previewCost)} ({previewMargin}%)
                </p>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Batas Peringatan Menipis
            </label>
            <input
              type="number"
              min={0}
              value={lowThresholdRaw}
              onChange={(e) => setLowThresholdRaw(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold tabular-nums outline-none focus:border-navy-600 focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Warna Label di Kasir
            </label>
            <div className="flex flex-wrap gap-2">
              {PRODUCT_COLOR_TAGS.map((tag) => (
                <button
                  key={tag.value}
                  type="button"
                  onClick={() => setColorTag(tag.value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition",
                    colorTag === tag.value
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-600"
                  )}
                >
                  <span className={cn("h-2.5 w-2.5 rounded-full", tag.dot)} />
                  {tag.label.split(" ")[0]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={trackStock}
                onChange={(e) => setTrackStock(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Pantau stok otomatis
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Tampilkan di kasir
            </label>
          </div>

          <p className="rounded-xl border border-navy-100 bg-navy-50/70 px-3.5 py-2 text-[11px] text-navy-800">
            Input &amp; perubahan jumlah stok dilakukan di menu{" "}
            <Link href="/stock" className="font-bold text-accent-600 underline">
              Stok
            </Link>{" "}
            agar setiap barang masuk dan stok opname tercatat rapi di riwayat.
          </p>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? "Simpan Perubahan" : "Tambah Produk"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Tambah Kategori Baru"
        size="sm"
      >
        <form onSubmit={handleCreateCategory} className="space-y-4">
          <input
            type="text"
            required
            autoFocus
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="Contoh: Kopi, Roti, Jasa Cuci"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingCat}
              className="flex-1 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-accent-600"
            >
              {savingCat ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Camera Barcode Scanner Modal for Product Form */}
      <BarcodeScannerModal
        open={barcodeScannerOpen}
        onClose={() => setBarcodeScannerOpen(false)}
        closeOnScan
        title="Scan Barcode Produk"
        subtitle="Arahkan kamera ke barcode kemasan barang."
        onScan={(code) => {
          const dup = products.find(
            (p) =>
              p.id !== editing?.id &&
              p.barcode &&
              p.barcode.trim().toLowerCase() === code.trim().toLowerCase()
          );
          if (dup) {
            toast.error(
              "Barcode sudah dipakai",
              `Kode "${code}" sudah terdaftar pada produk "${dup.name}".`
            );
            return;
          }
          setBarcode(code);
          toast.success("Barcode terbaca!", code);
        }}
      />
    </div>
  );
}
