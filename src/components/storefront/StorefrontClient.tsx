"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ImagePlus,
  Landmark,
  Loader2,
  LocateFixed,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Store,
  Upload,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  OnlineOrderItem,
  OnlineOrderType,
  PublicStorefrontData,
  PublicStorefrontProduct,
} from "@/types/database";
import { formatRupiah } from "@/lib/format";
import { calculateCheckoutTotals } from "@/lib/tax";
import {
  buildWhatsAppUrl,
  formatPhoneDisplay,
  normalizeWhatsAppNumber,
} from "@/lib/whatsapp";
import { getColorTagStyle } from "@/lib/constants";
import { cn, getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";

type OrderPaymentMethod = "qris" | "transfer" | "cash";

interface CartLine {
  product: PublicStorefrontProduct;
  qty: number;
}

interface CreatedOrderResult {
  order_code: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  payment_method: OrderPaymentMethod;
  order_type: OnlineOrderType;
  items: OnlineOrderItem[];
}

const ORDER_TYPE_OPTIONS: { value: OnlineOrderType; label: string }[] = [
  { value: "pickup", label: "Ambil di Tempat" },
  { value: "dine_in", label: "Makan di Tempat" },
  { value: "delivery", label: "Antar / Delivery" },
];

const PAYMENT_OPTIONS: { value: OrderPaymentMethod; label: string }[] = [
  { value: "qris", label: "QRIS" },
  { value: "transfer", label: "Transfer Bank" },
  { value: "cash", label: "Tunai di Kasir" },
];

export function StorefrontClient({ data }: { data: PublicStorefrontData }) {
  const toast = useToast();
  const { tenant, accepting_orders, categories, products } = data;

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [cart, setCart] = useState<CartLine[]>([]);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderType, setOrderType] = useState<OnlineOrderType>("pickup");
  const [paymentMethod, setPaymentMethod] =
    useState<OrderPaymentMethod>(
      tenant.payment_qris_url
        ? "qris"
        : tenant.payment_account_number
        ? "transfer"
        : "cash"
    );
  const [notes, setNotes] = useState("");
  // Delivery location state (required when orderType === "delivery")
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryMapsUrl, setDeliveryMapsUrl] = useState("");
  const [deliveryCoords, setDeliveryCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  // QRIS payment proof state (required when paymentMethod === "qris")
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] =
    useState<CreatedOrderResult | null>(null);

  const handleUseMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error(
        "Lokasi GPS tidak didukung",
        "Ketik alamat lengkap atau tempel link Google Maps Anda."
      );
      return;
    }

    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
        setDeliveryCoords({ lat, lng });
        setDeliveryMapsUrl(mapsUrl);
        if (!deliveryAddress.trim()) {
          setDeliveryAddress(`Titik GPS (${lat}, ${lng})`);
        }
        toast.success("Lokasi berhasil diambil!", "Titik peta & link Google Maps terpasang.");
        setLocatingGps(false);
      },
      (err) => {
        setLocatingGps(false);
        toast.error(
          "Gagal mengambil lokasi GPS",
          err.code === 1
            ? "Izinkan akses lokasi pada browser, atau isi alamat secara manual."
            : "Pastikan GPS aktif lalu coba lagi."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleProofFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Format file tidak didukung", "Gunakan JPG, PNG, atau WebP.");
      e.target.value = "";
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Ukuran gambar terlalu besar", "Maksimal 4 MB.");
      e.target.value = "";
      return;
    }
    setProofFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setProofPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== "all" && p.category_id !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [products, search, selectedCategory]);

  const getQtyInCart = (productId: string) =>
    cart.find((l) => l.product.id === productId)?.qty ?? 0;

  const totalItems = useMemo(
    () => cart.reduce((sum, l) => sum + l.qty, 0),
    [cart]
  );

  const subtotal = useMemo(
    () => cart.reduce((sum, l) => sum + l.product.price * l.qty, 0),
    [cart]
  );

  const totals = useMemo(
    () =>
      calculateCheckoutTotals({
        subtotal,
        discountType: null,
        discountValue: 0,
        taxEnabled: tenant.tax_enabled,
        taxRate: Number(tenant.tax_rate || 0),
        taxMode: tenant.tax_mode,
      }),
    [subtotal, tenant.tax_enabled, tenant.tax_rate, tenant.tax_mode]
  );

  const addItem = (product: PublicStorefrontProduct) => {
    if (!accepting_orders) {
      toast.info("Toko sedang tidak menerima pesanan online saat ini.");
      return;
    }
    if (product.track_stock && product.stock_qty <= 0) {
      toast.error("Stok habis", `"${product.name}" sedang tidak tersedia.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        if (product.track_stock && existing.qty >= product.stock_qty) {
          toast.error(
            "Stok tidak cukup",
            `Maksimal ${product.stock_qty} untuk "${product.name}".`
          );
          return prev;
        }
        return prev.map((l) =>
          l.product.id === product.id ? { ...l, qty: l.qty + 1 } : l
        );
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.product.id !== productId) return l;
          const next = l.qty + delta;
          if (next <= 0) return null;
          if (l.product.track_stock && next > l.product.stock_qty) {
            toast.error(
              "Stok tidak cukup",
              `Maksimal ${l.product.stock_qty} untuk "${l.product.name}".`
            );
            return l;
          }
          return { ...l, qty: next };
        })
        .filter((l): l is CartLine => l !== null)
    );
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;

    const normPhone = normalizeWhatsAppNumber(customerPhone);
    if (customerName.trim().length < 1) {
      toast.error("Nama pemesan wajib diisi.");
      return;
    }
    if (!normPhone || normPhone.length < 8) {
      toast.error("Nomor WhatsApp tidak valid", "Contoh: 081234567890.");
      return;
    }
    if (
      orderType === "delivery" &&
      !deliveryAddress.trim() &&
      !deliveryMapsUrl.trim()
    ) {
      toast.error(
        "Lokasi pengantaran wajib diisi",
        "Tekan 'Gunakan Lokasi Saya' atau ketik alamat lengkap Anda."
      );
      return;
    }
    if (paymentMethod === "qris" && !proofFile) {
      toast.error(
        "Bukti pembayaran QRIS wajib diunggah",
        "Scan QRIS, bayar, lalu upload foto/screenshot bukti transfer."
      );
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();

      let uploadedProofUrl: string | null = null;
      if (paymentMethod === "qris" && proofFile) {
        const ext = proofFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext)
          ? ext
          : "jpg";
        const randId =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        const filePath = `${tenant.slug}/${randId}.${safeExt}`;

        const { error: uploadErr } = await supabase.storage
          .from("order-payment-proofs")
          .upload(filePath, proofFile, {
            cacheControl: "3600",
            upsert: false,
            contentType: proofFile.type,
          });

        if (uploadErr) {
          throw new Error(
            uploadErr.message.includes("Bucket not found")
              ? "Penyimpanan bukti transfer belum aktif. Hubungi toko / jalankan migrasi 0024_online_order_delivery_and_proof.sql."
              : `Gagal mengunggah bukti transfer: ${uploadErr.message}`
          );
        }

        const { data: pubData } = supabase.storage
          .from("order-payment-proofs")
          .getPublicUrl(filePath);
        uploadedProofUrl = pubData.publicUrl;
      }

      const payloadItems = cart.map((l) => ({
        product_id: l.product.id,
        qty: l.qty,
      }));

      const { data: rpcData, error } = await supabase.rpc(
        "create_public_order",
        {
          p_slug: tenant.slug,
          p_customer_name: customerName.trim(),
          p_customer_phone: customerPhone.trim(),
          p_order_type: orderType,
          p_payment_method: paymentMethod,
          p_notes: notes.trim() || null,
          p_items: payloadItems,
          p_delivery_address:
            orderType === "delivery" ? deliveryAddress.trim() || null : null,
          p_delivery_maps_url:
            orderType === "delivery" ? deliveryMapsUrl.trim() || null : null,
          p_payment_proof_url: uploadedProofUrl,
        }
      );

      if (error) throw error;

      const res = rpcData as CreatedOrderResult;
      setOrderSuccess(res);
      setCart([]);
      setProofFile(null);
      setProofPreview(null);
      setCheckoutOpen(false);
      toast.success("Pesanan berhasil dikirim!", `Kode: ${res.order_code}`);
    } catch (err) {
      toast.error("Gagal mengirim pesanan", getReadableErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const renderPaymentDetails = (method: OrderPaymentMethod) => {
    if (method === "qris") {
      return tenant.payment_qris_url ? (
        <div className="rounded-2xl border border-navy-200/80 bg-white p-3.5 text-center">
          <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-navy-800">
            <QrCode className="h-3.5 w-3.5 text-accent-500" />
            Scan QRIS {tenant.name}
          </p>
          <div className="mx-auto w-48 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5">
            <img
              src={tenant.payment_qris_url}
              alt={`QRIS ${tenant.name}`}
              className="h-auto w-full object-contain"
            />
          </div>
          <a
            href={tenant.payment_qris_url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex text-[11px] font-bold text-accent-600 hover:underline"
          >
            Buka / Simpan Gambar QRIS
          </a>
        </div>
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          Gambar QRIS toko belum diunggah. Silakan konfirmasi pembayaran melalui
          WhatsApp toko setelah memesan.
        </div>
      );
    }

    if (method === "transfer") {
      return tenant.payment_account_number ? (
        <div className="rounded-2xl border border-navy-200/80 bg-white p-3.5 text-xs space-y-1">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-navy-500">
            <Landmark className="h-3.5 w-3.5 text-accent-500" />
            {tenant.payment_bank_name || "Transfer Bank"}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-base font-extrabold tabular-nums text-navy-900">
              {tenant.payment_account_number}
            </p>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(
                  tenant.payment_account_number || ""
                );
                toast.success("Nomor rekening disalin!");
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-navy-50 px-2.5 py-1 text-[11px] font-bold text-navy-800 ring-1 ring-navy-200 hover:bg-navy-100"
            >
              <Copy className="h-3 w-3" />
              Salin
            </button>
          </div>
          {tenant.payment_account_holder && (
            <p className="text-slate-600">
              a.n. <strong className="text-navy-900">{tenant.payment_account_holder}</strong>
            </p>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          Nomor rekening toko belum diatur. Silakan konfirmasi pembayaran
          melalui WhatsApp toko setelah memesan.
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
        Bayar langsung secara tunai di kasir saat mengambil / menerima pesanan.
      </div>
    );
  };

  const successWaText = orderSuccess
    ? [
        `Halo ${tenant.name}, saya ingin konfirmasi pesanan:`,
        `Kode Pesanan: ${orderSuccess.order_code}`,
        `Nama: ${customerName.trim()}`,
        `No. WA: ${formatPhoneDisplay(normalizeWhatsAppNumber(customerPhone))}`,
        `Tipe: ${
          ORDER_TYPE_OPTIONS.find((o) => o.value === orderSuccess.order_type)
            ?.label ?? orderSuccess.order_type
        }`,
        orderSuccess.order_type === "delivery" && deliveryAddress.trim()
          ? `Alamat Antar: ${deliveryAddress.trim()}`
          : "",
        orderSuccess.order_type === "delivery" && deliveryMapsUrl.trim()
          ? `Lokasi Maps: ${deliveryMapsUrl.trim()}`
          : "",
        `Metode Bayar: ${
          PAYMENT_OPTIONS.find((o) => o.value === orderSuccess.payment_method)
            ?.label ?? orderSuccess.payment_method
        }`,
        "",
        "Daftar Pesanan:",
        ...orderSuccess.items.map(
          (i) => `- ${i.qty}x ${i.name} (${formatRupiah(i.line_total)})`
        ),
        "",
        `Total: ${formatRupiah(orderSuccess.total_amount)}`,
        notes.trim() ? `Catatan: ${notes.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  return (
    <div className="min-h-screen bg-canvas pb-28">
      {/* Executive Store Header */}
      <header className="bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white">
        <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3.5 min-w-0">
            {tenant.logo_url ? (
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-white/20 bg-white p-1 shadow-card">
                <img
                  src={tenant.logo_url}
                  alt={tenant.name}
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-accent-400 ring-1 ring-white/15">
                <Store className="h-7 w-7" />
              </div>
            )}
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-300 ring-1 ring-inset ring-accent-400/30">
                Katalog &amp; Pesan Online
              </span>
              <h1 className="mt-1 truncate text-xl font-extrabold tracking-tight sm:text-2xl">
                {tenant.name}
              </h1>
              {tenant.address && (
                <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-navy-200">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-accent-400" />
                  {tenant.address}
                </p>
              )}
            </div>
          </div>

          {tenant.phone && (
            <a
              href={buildWhatsAppUrl(
                tenant.phone,
                `Halo ${tenant.name}, saya melihat menu online Anda dan ingin bertanya.`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500 hover:text-white"
            >
              <MessageCircle className="h-4 w-4" />
              Hubungi Toko
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 pt-5 sm:px-6">
        {!accepting_orders && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Toko sedang tidak menerima pesanan online saat ini. Anda tetap
              dapat melihat katalog menu di bawah.
            </span>
          </div>
        )}

        {/* Search & Category Pills */}
        <div className="sticky top-0 z-20 -mx-4 border-b border-slate-200/80 bg-canvas/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border sm:bg-white sm:shadow-soft">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari menu atau barang..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-accent-500 focus:ring-4 focus:ring-accent-500/10 sm:bg-slate-50"
            />
          </div>

          {categories.length > 0 && (
            <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedCategory("all")}
                className={cn(
                  "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition",
                  selectedCategory === "all"
                    ? "bg-navy-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-navy-50 hover:text-navy-800"
                )}
              >
                Semua ({products.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={cn(
                    "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition",
                    selectedCategory === cat.id
                      ? "bg-accent-500 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-navy-50 hover:text-navy-800"
                  )}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Product Catalog Grid */}
        {filteredProducts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-14 text-center text-sm text-slate-500">
            Menu tidak ditemukan. Coba kata kunci atau kategori lain.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {filteredProducts.map((product) => {
              const qty = getQtyInCart(product.id);
              const outOfStock = product.track_stock && product.stock_qty <= 0;
              const lowStock =
                product.track_stock &&
                product.stock_qty > 0 &&
                product.stock_qty <= product.low_stock_threshold;
              const tag = getColorTagStyle(product.color_tag);

              return (
                <div
                  key={product.id}
                  className={cn(
                    "flex flex-col justify-between rounded-2xl border bg-white p-3 shadow-soft transition",
                    qty > 0
                      ? "border-accent-500 ring-2 ring-accent-500/15"
                      : "border-slate-200/80",
                    outOfStock && "opacity-60"
                  )}
                >
                  <div>
                    {product.image_url ? (
                      <div className="relative mb-2.5 aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-100 bg-slate-50">
                        <img
                          src={product.image_url}
                          alt={product.name}
                          className="h-full w-full object-cover"
                        />
                        {outOfStock ? (
                          <span className="absolute right-1.5 top-1.5 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            Habis
                          </span>
                        ) : lowStock ? (
                          <span className="absolute right-1.5 top-1.5 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                            Sisa {product.stock_qty}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <div className="mb-2.5 flex items-center justify-between">
                        <span
                          className={cn(
                            "inline-flex h-10 w-10 items-center justify-center rounded-xl text-xs font-extrabold uppercase",
                            tag.bg,
                            tag.text
                          )}
                        >
                          {product.name.slice(0, 2)}
                        </span>
                        {outOfStock ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            Habis
                          </span>
                        ) : lowStock ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Sisa {product.stock_qty}
                          </span>
                        ) : null}
                      </div>
                    )}

                    <h2 className="line-clamp-2 text-sm font-bold leading-snug text-navy-900">
                      {product.name}
                    </h2>
                    <p className="mt-1 text-sm font-extrabold tabular-nums text-accent-600">
                      {formatRupiah(product.price)}
                    </p>
                  </div>

                  <div className="mt-3">
                    {outOfStock || !accepting_orders ? (
                      <button
                        type="button"
                        disabled
                        className="w-full cursor-not-allowed rounded-xl bg-slate-100 py-2 text-xs font-bold text-slate-400"
                      >
                        {outOfStock ? "Stok Habis" : "Tidak Tersedia"}
                      </button>
                    ) : qty === 0 ? (
                      <button
                        type="button"
                        onClick={() => addItem(product)}
                        className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-navy-900 py-2 text-xs font-bold text-white transition hover:bg-navy-800 active:scale-[0.98]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Pesan
                      </button>
                    ) : (
                      <div className="flex items-center justify-between rounded-xl border border-accent-200 bg-accent-50 p-1">
                        <button
                          type="button"
                          onClick={() => updateQty(product.id, -1)}
                          aria-label="Kurangi"
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-navy-900 shadow-sm"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="text-xs font-extrabold tabular-nums text-navy-900">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(product.id, 1)}
                          aria-label="Tambah"
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-500 text-white shadow-sm"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <footer className="pt-6 text-center text-[11px] text-slate-400">
          Katalog online didukung oleh{" "}
          <strong className="text-navy-700">LavePOS</strong>
        </footer>
      </main>

      {/* Floating Cart Bar */}
      {totalItems > 0 && (
        <div className="fixed inset-x-3 bottom-4 z-30 mx-auto max-w-4xl">
          <button
            type="button"
            onClick={() => setCheckoutOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-navy-900 px-5 py-3.5 text-white shadow-float transition hover:bg-navy-800 active:scale-[0.99]"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-8 min-w-8 items-center justify-center rounded-xl bg-accent-500 px-2 text-xs font-extrabold tabular-nums text-white">
                {totalItems}
              </span>
              <div className="text-left">
                <p className="text-sm font-extrabold leading-tight">
                  Lihat Pesanan &amp; Checkout
                </p>
                <p className="text-[11px] text-navy-200 tabular-nums">
                  {totalItems} item dipilih
                </p>
              </div>
            </div>
            <span className="text-base font-extrabold tabular-nums text-accent-300">
              {formatRupiah(totals.totalAmount)}
            </span>
          </button>
        </div>
      )}

      {/* Checkout Modal */}
      <Modal
        open={checkoutOpen}
        onClose={() => {
          if (!submitting) setCheckoutOpen(false);
        }}
        title="Konfirmasi Pesanan Anda"
        subtitle={`Pesan langsung dari ${tenant.name}`}
        size="md"
        sheetOnMobile
      >
        <form
          onSubmit={handleSubmitOrder}
          className="max-h-[78vh] space-y-4 overflow-y-auto pr-1"
        >
          {/* Cart Summary */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
            {cart.map((l) => (
              <div
                key={l.product.id}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-navy-900">
                    {l.product.name}
                  </p>
                  <p className="text-[11px] tabular-nums text-slate-500">
                    {formatRupiah(l.product.price)} × {l.qty} ={" "}
                    <strong className="text-navy-900">
                      {formatRupiah(l.product.price * l.qty)}
                    </strong>
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateQty(l.product.id, -1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="w-6 text-center font-bold tabular-nums">
                    {l.qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateQty(l.product.id, 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-accent-200 bg-accent-50 text-accent-700"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateQty(l.product.id, -l.qty)}
                    aria-label="Hapus item"
                    className="ml-0.5 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}

            <div className="space-y-1 border-t border-slate-200 pt-2 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="font-semibold tabular-nums text-slate-800">
                  {formatRupiah(totals.subtotal)}
                </span>
              </div>
              {tenant.tax_enabled && Number(tenant.tax_rate) > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>
                    {tenant.tax_name} {tenant.tax_rate}%{" "}
                    {tenant.tax_mode === "inclusive" ? "(termasuk)" : ""}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-800">
                    {formatRupiah(totals.taxAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-navy-900">
                <span>Total Bayar</span>
                <span className="tabular-nums text-accent-600">
                  {formatRupiah(totals.totalAmount)}
                </span>
              </div>
            </div>
          </div>

          {/* Customer Data */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Lengkap
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Contoh: Budi"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nomor WhatsApp
              </label>
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="081234567890"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-accent-500 focus:bg-white"
              />
              {normalizeWhatsAppNumber(customerPhone) && (
                <p className="mt-1 text-[11px] font-medium tabular-nums text-emerald-600">
                  Format WA: {normalizeWhatsAppNumber(customerPhone)}
                </p>
              )}
            </div>
          </div>

          {/* Order Type */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Tipe Pesanan
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {ORDER_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setOrderType(opt.value)}
                  className={cn(
                    "rounded-xl border px-2 py-2 text-[11px] font-bold transition",
                    orderType === opt.value
                      ? "border-navy-900 bg-navy-900 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-navy-50"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Delivery Location (required when Antar / Delivery) */}
          {orderType === "delivery" && (
            <div className="space-y-2.5 rounded-2xl border border-navy-200 bg-navy-50/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-navy-900">
                  <MapPin className="h-3.5 w-3.5 text-accent-500" />
                  Lokasi Pengantaran (Wajib)
                </label>
                <button
                  type="button"
                  disabled={locatingGps}
                  onClick={handleUseMyLocation}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-navy-800 disabled:opacity-60"
                >
                  {locatingGps ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <LocateFixed className="h-3 w-3 text-accent-400" />
                  )}
                  Gunakan Lokasi Saya
                </button>
              </div>

              <textarea
                rows={2}
                required={orderType === "delivery" && !deliveryMapsUrl.trim()}
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Contoh: Jl. Merdeka No. 12, RT 02/05, pagar hitam sebelah masjid"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs outline-none focus:border-accent-500"
              />

              <input
                type="url"
                value={deliveryMapsUrl}
                onChange={(e) => setDeliveryMapsUrl(e.target.value)}
                placeholder="Link Google Maps (otomatis terisi saat klik Gunakan Lokasi Saya)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs outline-none focus:border-accent-500"
              />

              {deliveryCoords && (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <iframe
                    title="Preview Lokasi Pengantaran"
                    src={`https://maps.google.com/maps?q=${deliveryCoords.lat},${deliveryCoords.lng}&z=16&output=embed`}
                    className="h-44 w-full border-0"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              )}

              {deliveryMapsUrl && (
                <a
                  href={deliveryMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-accent-600 hover:underline"
                >
                  <MapPin className="h-3 w-3" />
                  Cek titik lokasi di Google Maps
                </a>
              )}
            </div>
          )}

          {/* Payment Method + Live QRIS / Bank Info */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-slate-700">
              Metode Pembayaran
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {PAYMENT_OPTIONS.map((pm) => (
                <button
                  key={pm.value}
                  type="button"
                  onClick={() => setPaymentMethod(pm.value)}
                  className={cn(
                    "rounded-xl border px-2 py-2 text-[11px] font-bold transition",
                    paymentMethod === pm.value
                      ? "border-accent-500 bg-accent-500 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-accent-50"
                  )}
                >
                  {pm.label}
                </button>
              ))}
            </div>

            {renderPaymentDetails(paymentMethod)}

            {/* Required Proof Upload when paying with QRIS */}
            {paymentMethod === "qris" && (
              <div className="space-y-2 rounded-2xl border border-accent-200 bg-accent-50/50 p-3.5">
                <p className="text-xs font-bold text-navy-900">
                  Upload Bukti Transfer QRIS{" "}
                  <span className="text-rose-600">*Wajib</span>
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {proofPreview ? (
                    <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <img
                        src={proofPreview}
                        alt="Preview bukti QRIS"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setProofFile(null);
                          setProofPreview(null);
                        }}
                        aria-label="Hapus bukti"
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900/85 text-white hover:bg-rose-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-accent-300 bg-white text-accent-500">
                      <Upload className="h-6 w-6" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 text-xs">
                    <p className="truncate font-semibold text-navy-900">
                      {proofFile
                        ? proofFile.name
                        : "Belum ada bukti pembayaran dipilih"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Foto / screenshot pembayaran (JPG, PNG, WebP · Maks. 4 MB)
                    </p>
                    <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-navy-800">
                      <ImagePlus className="h-3.5 w-3.5" />
                      {proofFile ? "Ganti Bukti" : "Pilih Bukti Transfer"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleProofFileSelect}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan Pesanan (Opsional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Less sugar, meja nomor 4, atau alamat antar"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-accent-500 focus:bg-white"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || cart.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent-500 px-5 py-3.5 text-sm font-extrabold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Mengirim pesanan...
              </>
            ) : (
              <>
                <ShoppingBag className="h-4 w-4" />
                Kirim Pesanan · {formatRupiah(totals.totalAmount)}
              </>
            )}
          </button>
        </form>
      </Modal>

      {/* Order Success Modal */}
      <Modal
        open={Boolean(orderSuccess)}
        onClose={() => setOrderSuccess(null)}
        size="md"
      >
        {orderSuccess && (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-8 w-8" />
            </div>

            <div>
              <h2 className="text-xl font-extrabold text-navy-900">
                Pesanan Berhasil Dikirim!
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Simpan kode pesanan Anda dan tunjukkan atau kirim konfirmasi ke
                toko.
              </p>
            </div>

            <div className="rounded-2xl border border-navy-200 bg-navy-50/70 px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-500">
                Kode Pesanan
              </p>
              <p className="mt-0.5 font-mono text-2xl font-extrabold text-navy-900">
                {orderSuccess.order_code}
              </p>
              <p className="mt-1 text-sm font-extrabold tabular-nums text-accent-600">
                Total: {formatRupiah(orderSuccess.total_amount)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-left text-xs space-y-1">
              {orderSuccess.items.map((it, idx) => (
                <div
                  key={`${it.product_id}-${idx}`}
                  className="flex justify-between gap-2"
                >
                  <span>
                    {it.qty}× {it.name}
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatRupiah(it.line_total)}
                  </span>
                </div>
              ))}
            </div>

            {orderSuccess.payment_method !== "cash" && (
              <div className="text-left">
                {renderPaymentDetails(orderSuccess.payment_method)}
              </div>
            )}

            <div className="space-y-2 pt-1">
              {tenant.phone && (
                <a
                  href={buildWhatsAppUrl(tenant.phone, successWaText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  Konfirmasi via WhatsApp Toko
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setOrderSuccess(null);
                  setNotes("");
                }}
                className="w-full rounded-2xl bg-navy-900 px-5 py-3 text-sm font-bold text-white hover:bg-navy-800"
              >
                Pesan Lagi
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
