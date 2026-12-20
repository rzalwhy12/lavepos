"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Landmark,
  Link2,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Search,
  ShoppingBag,
  Tag,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  Category,
  Customer,
  DiscountType,
  OnlineOrder,
  OnlineOrderType,
  PaymentMethod,
  PosCheckoutResult,
  Product,
  Shift,
  Tenant,
} from "@/types/database";
import {
  formatDateTimeID,
  formatRupiah,
  getStockStatus,
  parseRupiahInput,
} from "@/lib/format";
import {
  buildWhatsAppUrl,
  formatPhoneDisplay,
  formatReceiptWhatsAppText,
  normalizeWhatsAppNumber,
} from "@/lib/whatsapp";
import {
  printReceiptInPlace,
  type PrintableReceiptData,
  type PrintPaperSize,
} from "@/lib/print-receipt";
import {
  downloadBlob,
  generateReceiptImageBlob,
  shareReceiptWithImageToWhatsApp,
} from "@/lib/receipt-image";
import { calculateCheckoutTotals } from "@/lib/tax";
import {
  getColorTagStyle,
  getQuickCashSuggestions,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
} from "@/lib/constants";
import { cn, getAppBaseUrl, getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge, StockStatusBadge } from "@/components/ui/Badge";
import { MenuQrModal } from "@/components/storefront/MenuQrModal";
import { BarcodeScannerModal } from "@/components/barcode/BarcodeScannerModal";
import { useBarcodeKeyboardListener } from "@/hooks/useBarcodeKeyboardListener";
import {
  applyLocalBarcodeUpdate,
  applyLocalStockDelta,
  cachePosCatalog,
} from "@/lib/offline/catalogCache";
import { enqueueSyncItem } from "@/lib/offline/db";
import {
  generateIdempotencyKey,
  generateOfflineRef,
  isNetworkError,
} from "@/lib/offline/syncEngine";

interface CartItem {
  product: Product;
  qty: number;
}

interface PosClientProps {
  tenant: Tenant;
  userId: string;
  subscriptionUsable: boolean;
  initialCategories: Category[];
  initialProducts: Product[];
  initialCustomers: Customer[];
  initialShift: Shift | null;
  initialOnlineOrders?: OnlineOrder[];
}

const ORDER_TYPE_LABELS: Record<OnlineOrderType, string> = {
  pickup: "Ambil di Tempat",
  dine_in: "Makan di Tempat",
  delivery: "Antar / Delivery",
};

export function PosClient({
  tenant,
  userId,
  subscriptionUsable,
  initialCategories,
  initialProducts,
  initialCustomers,
  initialShift,
  initialOnlineOrders = [],
}: PosClientProps) {
  const router = useRouter();
  const toast = useToast();

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [customers, setCustomers] = useState<Customer[]>(initialCustomers);
  const [shift, setShift] = useState<Shift | null>(initialShift);

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [cart, setCart] = useState<CartItem[]>([]);

  // Discount & customer
  const [showDiscountInput, setShowDiscountInput] = useState(false);
  const [discountType, setDiscountType] = useState<DiscountType>("amount");
  const [discountValueRaw, setDiscountValueRaw] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");

  // Payment
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [cashReceivedRaw, setCashReceivedRaw] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  // Mobile cart bottom sheet
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Quick-add customer modal
  const [customerModalOpen, setCustomerModalOpen] = useState(false);

  // Payment display modal (large QRIS / bank account for customer)
  const [paymentDisplayModal, setPaymentDisplayModal] = useState<
    "qris" | "transfer" | null
  >(null);

  // Incoming online orders from /menu/[slug]
  const [onlineOrders, setOnlineOrders] =
    useState<OnlineOrder[]>(initialOnlineOrders);
  const [onlineOrdersModalOpen, setOnlineOrdersModalOpen] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [cancelingOrderId, setCancelingOrderId] = useState<string | null>(null);
  const [activeOnlineOrder, setActiveOnlineOrder] =
    useState<OnlineOrder | null>(null);
  const [menuQrModalOpen, setMenuQrModalOpen] = useState(false);

  // Barcode scanner (Camera + USB/Bluetooth HID) state
  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [highlightedProductId, setHighlightedProductId] = useState<
    string | null
  >(null);
  const [unmatchedBarcode, setUnmatchedBarcode] = useState<string | null>(null);
  const [assignProductId, setAssignProductId] = useState("");
  const [assigningBarcode, setAssigningBarcode] = useState(false);

  // Offline checkout lock & receipt flag
  const checkoutLockRef = useRef(false);
  const [receiptIsOffline, setReceiptIsOffline] = useState(false);

  // Simpan snapshot katalog ke IndexedDB agar kasir & barcode scanner siap saat offline
  useEffect(() => {
    void cachePosCatalog({
      tenant,
      categories: initialCategories,
      products,
      customers,
    });
  }, [tenant, initialCategories, products, customers]);

  const storefrontUrl = `${getAppBaseUrl()}/menu/${tenant.slug}`;

  const handleCopyMenuLink = async () => {
    try {
      await navigator.clipboard.writeText(storefrontUrl);
      toast.success("Link menu disalin!", storefrontUrl);
    } catch {
      toast.error("Gagal menyalin link menu otomatis.");
    }
  };

  const refreshOnlineOrders = async () => {
    setLoadingOrders(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("online_orders")
        .select("*")
        .eq("tenant_id", tenant.id)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      setOnlineOrders((data ?? []) as OnlineOrder[]);
    } catch (err) {
      toast.error(
        "Gagal memuat pesanan online",
        getReadableErrorMessage(err)
      );
    } finally {
      setLoadingOrders(false);
    }
  };

  const handleLoadOnlineOrderToCart = async (order: OnlineOrder) => {
    const nextCart: CartItem[] = [];
    const missingItems: string[] = [];

    for (const oi of order.items ?? []) {
      const prod = products.find((p) => p.id === oi.product_id);
      if (!prod) {
        missingItems.push(`${oi.name} (tidak ditemukan/nonaktif)`);
        continue;
      }
      if (prod.track_stock && prod.stock_qty <= 0) {
        missingItems.push(`${prod.name} (stok habis)`);
        continue;
      }
      const qty =
        prod.track_stock && prod.stock_qty < oi.qty
          ? prod.stock_qty
          : oi.qty;
      if (qty < oi.qty) {
        missingItems.push(`${prod.name} (disesuaikan ke stok sisa ${qty})`);
      }
      nextCart.push({ product: prod, qty });
    }

    if (nextCart.length === 0) {
      toast.error(
        "Tidak bisa memuat pesanan",
        "Semua produk pada pesanan ini sudah habis atau tidak tersedia."
      );
      return;
    }

    if (missingItems.length > 0) {
      toast.info(
        "Sebagian item disesuaikan",
        missingItems.join(", ")
      );
    }

    // Cari atau tambahkan pelanggan otomatis berdasarkan nomor WA
    const normPhone = normalizeWhatsAppNumber(order.customer_phone);
    let matchedCustomer = customers.find(
      (c) => normPhone && c.phone_normalized === normPhone
    );

    if (!matchedCustomer && order.customer_name.trim()) {
      try {
        const supabase = createClient();
        const { data: created } = await supabase
          .from("customers")
          .insert({
            tenant_id: tenant.id,
            name: order.customer_name.trim(),
            phone_raw: order.customer_phone,
            phone_normalized: normPhone || null,
          })
          .select("*")
          .single();
        if (created) {
          matchedCustomer = created as Customer;
          setCustomers((prev) => [matchedCustomer!, ...prev]);
        }
      } catch {
        // Biarkan tetap lanjut meski gagal auto-create customer
      }
    }

    setCart(nextCart);
    setPaymentMethod(order.payment_method);
    setSelectedCustomerId(matchedCustomer?.id || "");
    setCashReceivedRaw("");
    setDiscountValueRaw("");
    setShowDiscountInput(false);
    setActiveOnlineOrder(order);
    setOnlineOrdersModalOpen(false);
    toast.success(
      `Pesanan ${order.order_code} dimuat ke kasir`,
      "Periksa pembayaran lalu tekan Bayar untuk menyelesaikan."
    );
  };

  const handleCancelOnlineOrder = async (order: OnlineOrder) => {
    if (!window.confirm(`Batalkan pesanan online ${order.order_code}?`)) return;
    setCancelingOrderId(order.id);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("online_orders")
        .update({ status: "canceled" })
        .eq("id", order.id)
        .eq("tenant_id", tenant.id);
      if (error) throw error;
      setOnlineOrders((prev) => prev.filter((o) => o.id !== order.id));
      if (activeOnlineOrder?.id === order.id) {
        setActiveOnlineOrder(null);
      }
      toast.success(`Pesanan ${order.order_code} dibatalkan`);
    } catch (err) {
      toast.error("Gagal membatalkan pesanan", getReadableErrorMessage(err));
    } finally {
      setCancelingOrderId(null);
    }
  };
  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Shift modal
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftCashRaw, setShiftCashRaw] = useState("");
  const [shiftNotes, setShiftNotes] = useState("");
  const [savingShift, setSavingShift] = useState(false);

  // Success receipt modal
  const [receiptResult, setReceiptResult] = useState<PosCheckoutResult | null>(
    null
  );
  const [receiptWaPhone, setReceiptWaPhone] = useState("");
  const [paperSize, setPaperSize] = useState<PrintPaperSize>("thermal80");
  const [sendingWaPhoto, setSendingWaPhoto] = useState(false);
  const [downloadingPhoto, setDownloadingPhoto] = useState(false);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== "all" && p.category_id !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, search, selectedCategory]);

  const handleBarcodeScanned = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const lowered = code.toLowerCase();

    // Cari berdasarkan barcode terlebih dahulu, lalu fallback ke SKU
    const matched =
      products.find(
        (p) => p.barcode && p.barcode.trim().toLowerCase() === lowered
      ) ??
      products.find((p) => p.sku && p.sku.trim().toLowerCase() === lowered);

    if (!matched) {
      toast.error(
        "Barcode tidak ditemukan",
        `Kode "${code}" belum terdaftar di produk usaha Anda.`
      );
      setUnmatchedBarcode(code);
      setAssignProductId("");
      return;
    }

    if (!matched.is_active) {
      toast.error(
        "Produk nonaktif",
        `"${matched.name}" sedang dinonaktifkan dan tidak bisa dijual.`
      );
      return;
    }

    if (matched.track_stock && matched.stock_qty <= 0) {
      toast.error(
        "Stok habis",
        `Stok "${matched.name}" sedang habis (0).`
      );
      return;
    }

    addToCart(matched);
    setHighlightedProductId(matched.id);
    window.setTimeout(() => {
      setHighlightedProductId((cur) => (cur === matched.id ? null : cur));
    }, 1400);
    toast.success("Ditambahkan ke keranjang", `${matched.name} (${code})`);
  };

  const anyModalOpen =
    mobileCartOpen ||
    customerModalOpen ||
    shiftModalOpen ||
    Boolean(receiptResult) ||
    Boolean(paymentDisplayModal) ||
    onlineOrdersModalOpen ||
    menuQrModalOpen ||
    barcodeScannerOpen ||
    Boolean(unmatchedBarcode);

  useBarcodeKeyboardListener({
    onScan: handleBarcodeScanned,
    enabled: !anyModalOpen,
    cooldownMs: 800,
  });

  const handleAssignBarcodeToProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unmatchedBarcode || !assignProductId) return;

    setAssigningBarcode(true);
    try {
      const targetProd = products.find((p) => p.id === assignProductId);
      if (!targetProd) return;

      const queueOfflineBarcode = async () => {
        const nowIso = new Date().toISOString();
        await enqueueSyncItem({
          idempotency_key: generateIdempotencyKey(),
          tenant_id: tenant.id,
          user_id: userId,
          entity_type: "product_barcode",
          offline_ref: generateOfflineRef(),
          payload: {
            product_id: targetProd.id,
            product_name: targetProd.name,
            barcode: unmatchedBarcode,
          },
          summary: {
            label: `Assign barcode ${unmatchedBarcode} → ${targetProd.name}`,
            item_count: 1,
            total_amount: 0,
          },
          status: "pending",
          retry_count: 0,
          last_error: null,
          created_at: nowIso,
          updated_at: nowIso,
        });
        await applyLocalBarcodeUpdate(tenant.id, targetProd.id, unmatchedBarcode);
        const updatedLocal: Product = { ...targetProd, barcode: unmatchedBarcode };
        setProducts((prev) =>
          prev.map((p) => (p.id === updatedLocal.id ? updatedLocal : p))
        );
        toast.info(
          "Disimpan offline (menunggu sinkron)",
          `Barcode "${unmatchedBarcode}" dipasang sementara ke "${targetProd.name}".`
        );
        setUnmatchedBarcode(null);
        setAssignProductId("");
        addToCart(updatedLocal);
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await queueOfflineBarcode();
        return;
      }

      const supabase = createClient();
      const { data: updated, error } = await supabase
        .from("products")
        .update({ barcode: unmatchedBarcode })
        .eq("id", assignProductId)
        .eq("tenant_id", tenant.id)
        .select("*, categories(id, name, color)")
        .single();

      if (error) {
        if (isNetworkError(error)) {
          await queueOfflineBarcode();
          return;
        }
        throw error;
      }
      const prod = updated as Product;
      setProducts((prev) => prev.map((p) => (p.id === prod.id ? prod : p)));
      toast.success(
        "Barcode berhasil disimpan!",
        `Kode "${unmatchedBarcode}" sekarang terhubung ke "${prod.name}".`
      );
      setUnmatchedBarcode(null);
      setAssignProductId("");
      addToCart(prod);
    } catch (err) {
      toast.error("Gagal menetapkan barcode", getReadableErrorMessage(err));
    } finally {
      setAssigningBarcode(false);
    }
  };

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.product.id, item.qty);
    }
    return map;
  }, [cart]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.product.price * item.qty, 0),
    [cart]
  );

  const parsedDiscountValue =
    discountType === "percent"
      ? Number(discountValueRaw.replace(",", ".")) || 0
      : parseRupiahInput(discountValueRaw);

  const totals = useMemo(
    () =>
      calculateCheckoutTotals({
        subtotal,
        discountType: parsedDiscountValue > 0 ? discountType : null,
        discountValue: parsedDiscountValue,
        taxEnabled: tenant.tax_enabled,
        taxRate: Number(tenant.tax_rate || 0),
        taxMode: tenant.tax_mode,
      }),
    [
      subtotal,
      discountType,
      parsedDiscountValue,
      tenant.tax_enabled,
      tenant.tax_rate,
      tenant.tax_mode,
    ]
  );

  const totalItemsCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.qty, 0),
    [cart]
  );

  const cashReceived =
    paymentMethod === "cash"
      ? cashReceivedRaw
        ? parseRupiahInput(cashReceivedRaw)
        : 0
      : totals.totalAmount;

  const changeAmount =
    paymentMethod === "cash" ? Math.max(0, cashReceived - totals.totalAmount) : 0;

  const quickCashSuggestions = useMemo(
    () => getQuickCashSuggestions(totals.totalAmount),
    [totals.totalAmount]
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const addToCart = (product: Product) => {
    if (!product.is_active) return;

    const currentQty = cartQtyMap.get(product.id) ?? 0;
    if (product.track_stock && currentQty >= product.stock_qty) {
      toast.error(
        product.stock_qty <= 0
          ? `Stok ${product.name} sedang habis.`
          : `Stok ${product.name} hanya tersisa ${product.stock_qty}.`
      );
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx === -1) return [...prev, { product, qty: 1 }];
      const next = [...prev];
      next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
      return next;
    });
  };

  const updateQty = (productId: string, delta: number) => {
    const existing = cart.find((i) => i.product.id === productId);
    if (!existing) return;

    const nextQty = existing.qty + delta;
    if (nextQty <= 0) {
      removeFromCartWithUndo(productId);
      return;
    }

    if (
      existing.product.track_stock &&
      nextQty > existing.product.stock_qty
    ) {
      toast.error(
        `Stok ${existing.product.name} hanya tersisa ${existing.product.stock_qty}.`
      );
      return;
    }

    setCart((prev) =>
      prev.map((i) =>
        i.product.id === productId ? { ...i, qty: nextQty } : i
      )
    );
  };

  const removeFromCartWithUndo = (productId: string) => {
    const removedIndex = cart.findIndex((i) => i.product.id === productId);
    if (removedIndex === -1) return;
    const removedItem = cart[removedIndex];

    setCart((prev) => prev.filter((i) => i.product.id !== productId));

    toast.undo(
      `"${removedItem.product.name}" dihapus`,
      () => {
        setCart((prev) => {
          if (prev.some((i) => i.product.id === removedItem.product.id)) {
            return prev;
          }
          const copy = [...prev];
          copy.splice(Math.min(removedIndex, copy.length), 0, removedItem);
          return copy;
        });
      },
      "Ketuk Urungkan untuk mengembalikan ke keranjang."
    );
  };

  const clearCart = () => {
    if (cart.length === 0) return;
    const snapshot = [...cart];
    setCart([]);
    setDiscountValueRaw("");
    setCashReceivedRaw("");
    toast.undo("Keranjang dikosongkan", () => setCart(snapshot));
  };

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;

    setSavingCustomer(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("customers")
        .insert({
          tenant_id: tenant.id,
          name: newCustName.trim(),
          phone_raw: newCustPhone.trim() || null,
          tags: ["Kasir"],
        })
        .select("*")
        .single();

      if (error) throw error;

      const created = data as Customer;
      setCustomers((prev) => [created, ...prev]);
      setSelectedCustomerId(created.id);
      setNewCustName("");
      setNewCustPhone("");
      setCustomerModalOpen(false);
      toast.success(`Pelanggan "${created.name}" ditambahkan`);
    } catch (err) {
      toast.error("Gagal menambah pelanggan", getReadableErrorMessage(err));
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleShiftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingShift(true);
    try {
      const supabase = createClient();
      const amount = parseRupiahInput(shiftCashRaw);

      if (!shift) {
        const { data, error } = await supabase
          .from("shifts")
          .insert({
            tenant_id: tenant.id,
            opened_by: userId,
            opening_cash: amount,
            notes: shiftNotes.trim() || null,
            status: "open",
          })
          .select("*")
          .single();

        if (error) throw error;
        setShift(data as Shift);
        toast.success("Shift kasir dibuka", `Modal awal ${formatRupiah(amount)}`);
      } else {
        const expected =
          Number(shift.opening_cash || 0) + Number(shift.cash_sales_total || 0);
        const { error } = await supabase
          .from("shifts")
          .update({
            status: "closed",
            closed_by: userId,
            closing_cash: amount,
            expected_cash: expected,
            notes: shiftNotes.trim() || shift.notes,
            closed_at: new Date().toISOString(),
          })
          .eq("id", shift.id);

        if (error) throw error;
        setShift(null);
        toast.success(
          "Shift kasir ditutup",
          `Kas fisik ${formatRupiah(amount)} tercatat.`
        );
      }

      setShiftCashRaw("");
      setShiftNotes("");
      setShiftModalOpen(false);
      router.refresh();
    } catch (err) {
      toast.error("Gagal menyimpan shift", getReadableErrorMessage(err));
    } finally {
      setSavingShift(false);
    }
  };

  const handleCheckout = async () => {
    if (!subscriptionUsable) {
      toast.error(
        "Langganan berakhir",
        "Perpanjang paket di menu Pengaturan untuk melakukan transaksi."
      );
      return;
    }

    if (cart.length === 0) {
      toast.error("Keranjang masih kosong.");
      return;
    }

    const effectiveCash =
      paymentMethod === "cash"
        ? cashReceivedRaw
          ? parseRupiahInput(cashReceivedRaw)
          : totals.totalAmount
        : totals.totalAmount;

    if (paymentMethod === "cash" && effectiveCash < totals.totalAmount) {
      toast.error(
        "Uang tunai belum cukup",
        `Kurang ${formatRupiah(totals.totalAmount - effectiveCash)}`
      );
      return;
    }

    if (checkoutLockRef.current) return;
    checkoutLockRef.current = true;
    setSubmitting(true);

    const saveOfflineTransaction = async () => {
      const idempotencyKey = generateIdempotencyKey();
      const offlineRef = generateOfflineRef();
      const nowIso = new Date().toISOString();
      const soldItems = cart.map((item) => ({
        product_id: item.product.id,
        qty: item.qty,
        name: item.product.name,
        price: item.product.price,
      }));
      const notes = activeOnlineOrder
        ? `Pesanan Online ${activeOnlineOrder.order_code} (${ORDER_TYPE_LABELS[activeOnlineOrder.order_type]})${
            activeOnlineOrder.notes ? ` · ${activeOnlineOrder.notes}` : ""
          }`
        : null;

      await enqueueSyncItem({
        idempotency_key: idempotencyKey,
        tenant_id: tenant.id,
        user_id: userId,
        entity_type: "pos_transaction",
        offline_ref: offlineRef,
        payload: {
          items: soldItems,
          payment_method: paymentMethod,
          cash_received: effectiveCash,
          discount_type: parsedDiscountValue > 0 ? discountType : null,
          discount_value: parsedDiscountValue > 0 ? parsedDiscountValue : 0,
          customer_id: selectedCustomerId || null,
          customer_name:
            selectedCustomer?.name || activeOnlineOrder?.customer_name || null,
          customer_phone:
            selectedCustomer?.phone_normalized ||
            activeOnlineOrder?.customer_phone ||
            null,
          shift_id: shift?.id || null,
          notes,
        },
        summary: {
          label: `${soldItems.reduce((s, i) => s + i.qty, 0)} item (${PAYMENT_METHOD_LABELS[paymentMethod]})`,
          item_count: soldItems.reduce((s, i) => s + i.qty, 0),
          total_amount: totals.totalAmount,
          payment_method: paymentMethod,
          customer_name: selectedCustomer?.name || null,
        },
        status: "pending",
        retry_count: 0,
        last_error: null,
        created_at: nowIso,
        updated_at: nowIso,
      });

      await applyLocalStockDelta(
        tenant.id,
        soldItems.map((i) => ({ product_id: i.product_id, qty: i.qty }))
      );

      setProducts((prev) =>
        prev.map((p) => {
          const sold = cart.find((c) => c.product.id === p.id);
          if (!sold || !p.track_stock) return p;
          return { ...p, stock_qty: Math.max(0, p.stock_qty - sold.qty) };
        })
      );

      const offlineReceipt: PosCheckoutResult = {
        id: idempotencyKey,
        invoice_number: offlineRef,
        receipt_token: offlineRef,
        created_at: nowIso,
        payment_method: paymentMethod,
        subtotal: totals.subtotal,
        discount_type: parsedDiscountValue > 0 ? discountType : null,
        discount_value: parsedDiscountValue > 0 ? parsedDiscountValue : 0,
        discount_amount: totals.discountAmount,
        tax_enabled: tenant.tax_enabled,
        tax_name: tenant.tax_name,
        tax_rate: Number(tenant.tax_rate || 0),
        tax_mode: tenant.tax_mode,
        tax_amount: totals.taxAmount,
        total_amount: totals.totalAmount,
        cash_received: effectiveCash,
        change_amount: Math.max(0, effectiveCash - totals.totalAmount),
        customer_name:
          selectedCustomer?.name || activeOnlineOrder?.customer_name || null,
        customer_phone:
          selectedCustomer?.phone_normalized ||
          activeOnlineOrder?.customer_phone ||
          null,
        cashier_name: "Kasir (Offline)",
        items: soldItems.map((i) => ({
          product_id: i.product_id,
          name: i.name,
          sku: null,
          qty: i.qty,
          unit_price: i.price,
          line_total: i.price * i.qty,
        })),
      };

      setCart([]);
      setDiscountValueRaw("");
      setShowDiscountInput(false);
      setCashReceivedRaw("");
      setSelectedCustomerId("");
      setMobileCartOpen(false);
      setReceiptIsOffline(true);
      setReceiptResult(offlineReceipt);
      setReceiptWaPhone(offlineReceipt.customer_phone || "");

      toast.info(
        "Transaksi disimpan OFFLINE",
        `${offlineRef} akan otomatis disinkronkan saat internet kembali aktif.`
      );
    };

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await saveOfflineTransaction();
        return;
      }

      const supabase = createClient();
      const payloadItems = cart.map((item) => ({
        product_id: item.product.id,
        qty: item.qty,
      }));

      const { data, error } = await supabase.rpc("create_pos_transaction", {
        p_tenant_id: tenant.id,
        p_items: payloadItems,
        p_payment_method: paymentMethod,
        p_cash_received: effectiveCash,
        p_discount_type: parsedDiscountValue > 0 ? discountType : null,
        p_discount_value: parsedDiscountValue > 0 ? parsedDiscountValue : 0,
        p_customer_id: selectedCustomerId || null,
        p_customer_name: activeOnlineOrder?.customer_name || null,
        p_customer_phone: activeOnlineOrder?.customer_phone || null,
        p_shift_id: shift?.id || null,
        p_notes: activeOnlineOrder
          ? `Pesanan Online ${activeOnlineOrder.order_code} (${ORDER_TYPE_LABELS[activeOnlineOrder.order_type]})${
              activeOnlineOrder.delivery_address
                ? ` · Alamat: ${activeOnlineOrder.delivery_address}`
                : ""
            }${
              activeOnlineOrder.delivery_maps_url
                ? ` · Maps: ${activeOnlineOrder.delivery_maps_url}`
                : ""
            }${
              activeOnlineOrder.notes ? ` · ${activeOnlineOrder.notes}` : ""
            }`
          : null,
      });

      if (error) {
        if (isNetworkError(error)) {
          await saveOfflineTransaction();
          return;
        }
        throw error;
      }

      const result = data as PosCheckoutResult;

      // Tandai pesanan online sebagai selesai bila berasal dari /menu/[slug]
      if (activeOnlineOrder) {
        await supabase
          .from("online_orders")
          .update({
            status: "completed",
            transaction_id: result.id,
          })
          .eq("id", activeOnlineOrder.id)
          .eq("tenant_id", tenant.id);
        setOnlineOrders((prev) =>
          prev.filter((o) => o.id !== activeOnlineOrder.id)
        );
        setActiveOnlineOrder(null);
      }

      // Perbarui stok lokal secara instan agar tampilan langsung responsif
      setProducts((prev) =>
        prev.map((p) => {
          const sold = cart.find((c) => c.product.id === p.id);
          if (!sold || !p.track_stock) return p;
          return { ...p, stock_qty: Math.max(0, p.stock_qty - sold.qty) };
        })
      );

      // Update total tunai shift lokal
      if (shift && paymentMethod === "cash") {
        setShift({
          ...shift,
          cash_sales_total:
            Number(shift.cash_sales_total || 0) + Number(result.total_amount),
        });
      }

      // Reset keranjang & tampilkan modal sukses
      setCart([]);
      setDiscountValueRaw("");
      setShowDiscountInput(false);
      setCashReceivedRaw("");
      setSelectedCustomerId("");
      setMobileCartOpen(false);
      setReceiptIsOffline(false);
      setReceiptResult(result);
      setReceiptWaPhone(result.customer_phone || "");

      toast.success("Transaksi berhasil!", result.invoice_number);
      router.refresh();
    } catch (err) {
      if (isNetworkError(err)) {
        try {
          await saveOfflineTransaction();
          return;
        } catch (offErr) {
          toast.error("Gagal menyimpan transaksi offline", getReadableErrorMessage(offErr));
          return;
        }
      }
      toast.error("Transaksi gagal", getReadableErrorMessage(err));
    } finally {
      checkoutLockRef.current = false;
      setSubmitting(false);
    }
  };

  const receiptUrl = receiptResult
    ? `${getAppBaseUrl()}/r/${receiptResult.receipt_token}`
    : "";

  const waMessageText = receiptResult
    ? formatReceiptWhatsAppText({
        businessName: tenant.name,
        businessAddress: tenant.address,
        invoiceNumber: receiptResult.invoice_number,
        createdAt: receiptResult.created_at,
        cashierName: receiptResult.cashier_name,
        customerName: receiptResult.customer_name,
        paymentMethod: receiptResult.payment_method,
        items: receiptResult.items,
        subtotal: receiptResult.subtotal,
        discountAmount: receiptResult.discount_amount,
        taxEnabled: receiptResult.tax_enabled,
        taxName: receiptResult.tax_name,
        taxRate: receiptResult.tax_rate,
        taxMode: receiptResult.tax_mode,
        taxAmount: receiptResult.tax_amount,
        totalAmount: receiptResult.total_amount,
        cashReceived: receiptResult.cash_received,
        changeAmount: receiptResult.change_amount,
        receiptUrl,
        footer: tenant.receipt_footer,
      })
    : "";

  const waHref = receiptResult
    ? buildWhatsAppUrl(receiptWaPhone, waMessageText)
    : "#";

  const printableReceiptData: PrintableReceiptData | null = receiptResult
    ? {
        businessName: tenant.name,
        businessPhone: tenant.phone,
        businessAddress: tenant.address,
        businessLogoUrl: tenant.logo_url,
        receiptFooter: tenant.receipt_footer,
        invoiceNumber: receiptResult.invoice_number,
        status: "paid",
        createdAt: receiptResult.created_at,
        cashierName: receiptResult.cashier_name,
        customerName: receiptResult.customer_name,
        paymentMethod: receiptResult.payment_method,
        items: receiptResult.items,
        subtotal: receiptResult.subtotal,
        discountAmount: receiptResult.discount_amount,
        taxEnabled: receiptResult.tax_enabled,
        taxName: receiptResult.tax_name,
        taxRate: receiptResult.tax_rate,
        taxMode: receiptResult.tax_mode,
        taxAmount: receiptResult.tax_amount,
        totalAmount: receiptResult.total_amount,
        cashReceived: receiptResult.cash_received,
        changeAmount: receiptResult.change_amount,
      }
    : null;

  const handleSendWaWithPhoto = async () => {
    if (!printableReceiptData) return;
    setSendingWaPhoto(true);
    try {
      const outcome = await shareReceiptWithImageToWhatsApp({
        data: printableReceiptData,
        waUrl: waHref,
        messageText: waMessageText,
      });
      if (outcome === "clipboard_and_wa") {
        toast.success(
          "Foto nota disalin & diunduh!",
          "Di WhatsApp Web tinggal tekan Ctrl+V untuk melampirkan foto nota."
        );
      } else if (outcome === "downloaded_and_wa") {
        toast.info(
          "Foto nota diunduh",
          "Lampirkan file PNG yang terunduh di chat WhatsApp yang terbuka."
        );
      }
    } catch {
      window.open(waHref, "_blank", "noopener,noreferrer");
    } finally {
      setSendingWaPhoto(false);
    }
  };

  const handleDownloadReceiptPhoto = async () => {
    if (!printableReceiptData) return;
    setDownloadingPhoto(true);
    try {
      const blob = await generateReceiptImageBlob(printableReceiptData);
      downloadBlob(
        blob,
        `nota-${printableReceiptData.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "")}.png`
      );
      toast.success("Foto nota (PNG) diunduh!");
    } catch {
      toast.error("Gagal membuat foto nota.");
    } finally {
      setDownloadingPhoto(false);
    }
  };

  // Reusable cart & checkout panel for desktop split-screen and mobile bottom sheet
  const renderCartPanel = () => (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-navy-900 text-accent-400">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-navy-900">Keranjang</h2>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {totalItemsCount} item dipilih
            </p>
          </div>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={clearCart}
            className="rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
          >
            Kosongkan
          </button>
        )}
      </div>

      {/* Active Online Order Banner */}
      {activeOnlineOrder && (
        <div className="flex items-center justify-between gap-2 border-b border-accent-200 bg-accent-50 px-4 py-2 text-xs text-accent-900">
          <div className="min-w-0 truncate">
            <span className="font-extrabold">Pesanan Online:</span>{" "}
            <span className="font-mono font-bold">
              {activeOnlineOrder.order_code}
            </span>{" "}
            · {activeOnlineOrder.customer_name}
          </div>
          <button
            type="button"
            onClick={() => setActiveOnlineOrder(null)}
            aria-label="Lepas tautan pesanan online"
            className="shrink-0 rounded p-0.5 text-accent-700 hover:bg-accent-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Customer Picker */}
      <div className="border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <select
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
            aria-label="Pilih pelanggan"
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-emerald-500 focus:bg-white"
          >
            <option value="">Pelanggan Umum (Walk-in)</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.phone_normalized ? ` · ${c.phone_normalized}` : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setCustomerModalOpen(true)}
            title="Tambah pelanggan cepat"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-navy-200 bg-navy-50 text-navy-700 transition hover:bg-navy-900 hover:text-white"
          >
            <UserPlus className="h-4 w-4" />
          </button>
        </div>
        {selectedCustomer?.phone_normalized && (
          <p className="mt-1.5 text-[11px] font-medium text-accent-700 tabular-nums">
            Nota WA siap dikirim ke {formatPhoneDisplay(selectedCustomer.phone_normalized)}
          </p>
        )}
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {cart.length === 0 ? (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-700">
              Keranjang masih kosong
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Ketuk produk di katalog untuk mulai transaksi.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {cart.map((item) => (
              <div
                key={item.product.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {item.product.name}
                  </p>
                  <p className="text-xs font-medium text-slate-500 tabular-nums">
                    {formatRupiah(item.product.price)} × {item.qty} ={" "}
                    <span className="font-bold text-slate-800">
                      {formatRupiah(item.product.price * item.qty)}
                    </span>
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateQty(item.product.id, -1)}
                    aria-label="Kurangi jumlah"
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 active:scale-95"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-6 text-center text-sm font-bold tabular-nums text-slate-900">
                    {item.qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateQty(item.product.id, 1)}
                    aria-label="Tambah jumlah"
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-accent-200 bg-accent-50 text-accent-700 active:scale-95"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromCartWithUndo(item.product.id)}
                    aria-label="Hapus item"
                    className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Totals & Payment */}
      <div className="space-y-3 border-t border-slate-200/80 bg-white px-4 pb-4 pt-3">
        {/* Discount Toggle */}
        <div>
          {!showDiscountInput ? (
            <button
              type="button"
              onClick={() => setShowDiscountInput(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-600 hover:text-accent-700"
            >
              <Tag className="h-3.5 w-3.5" />
              + Tambah diskon transaksi
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
              <div className="flex shrink-0 rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType("amount");
                    setDiscountValueRaw("");
                  }}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] font-bold",
                    discountType === "amount"
                      ? "bg-navy-900 text-white"
                      : "text-slate-600"
                  )}
                >
                  Rp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType("percent");
                    setDiscountValueRaw("");
                  }}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] font-bold",
                    discountType === "percent"
                      ? "bg-navy-900 text-white"
                      : "text-slate-600"
                  )}
                >
                  %
                </button>
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={discountValueRaw}
                onChange={(e) => setDiscountValueRaw(e.target.value)}
                placeholder={discountType === "percent" ? "Contoh: 10" : "Contoh: 5000"}
                className="min-w-0 flex-1 bg-transparent px-2 text-xs font-semibold tabular-nums outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setDiscountValueRaw("");
                  setShowDiscountInput(false);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Summary Lines */}
        <div className="space-y-1 text-xs">
          <div className="flex justify-between text-slate-500">
            <span>Subtotal</span>
            <span className="font-semibold tabular-nums text-slate-700">
              {formatRupiah(totals.subtotal)}
            </span>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex justify-between text-rose-600">
              <span>Diskon</span>
              <span className="font-semibold tabular-nums">
                -{formatRupiah(totals.discountAmount)}
              </span>
            </div>
          )}
          {tenant.tax_enabled && Number(tenant.tax_rate) > 0 && (
            <div className="flex justify-between text-slate-500">
              <span>
                {tenant.tax_name} {tenant.tax_rate}%{" "}
                {tenant.tax_mode === "inclusive" ? "(termasuk)" : ""}
              </span>
              <span className="font-semibold tabular-nums text-slate-700">
                {formatRupiah(totals.taxAmount)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-dashed border-slate-200 pt-2 text-base font-extrabold text-navy-900">
            <span>Total</span>
            <span className="tabular-nums text-navy-900">
              {formatRupiah(totals.totalAmount)}
            </span>
          </div>
        </div>

        {/* Payment Method Pills */}
        <div className="grid grid-cols-4 gap-1.5">
          {PAYMENT_METHODS.map((pm) => (
            <button
              key={pm.value}
              type="button"
              onClick={() => {
                setPaymentMethod(pm.value);
                if (pm.value !== "cash") setCashReceivedRaw("");
              }}
              className={cn(
                "rounded-xl border px-2 py-2 text-[11px] font-bold transition",
                paymentMethod === pm.value
                  ? "border-navy-900 bg-navy-900 text-white shadow-sm"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-navy-50 hover:text-navy-800"
              )}
            >
              {pm.label}
            </button>
          ))}
        </div>

        {/* Tenant QRIS Display when QRIS selected */}
        {paymentMethod === "qris" && totals.totalAmount > 0 && (
          <div className="rounded-2xl border border-navy-200 bg-navy-50/60 p-3 text-xs">
            {tenant.payment_qris_url ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentDisplayModal("qris")}
                  className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-sm"
                >
                  <img
                    src={tenant.payment_qris_url}
                    alt="QRIS usaha"
                    className="h-full w-full object-contain"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-navy-900">Scan QRIS {tenant.name}</p>
                  <p className="text-[11px] font-semibold tabular-nums text-accent-600">
                    Tagihan: {formatRupiah(totals.totalAmount)}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPaymentDisplayModal("qris")}
                    className="mt-1 inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-navy-800"
                  >
                    <Maximize2 className="h-3 w-3" />
                    Tampilkan QRIS Besar
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-[11px] text-slate-600">
                <QrCode className="h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  QRIS usaha belum diunggah. Owner dapat mengaturnya di menu{" "}
                  <Link
                    href="/settings"
                    className="font-bold text-navy-800 underline"
                  >
                    Pengaturan
                  </Link>
                  .
                </span>
              </div>
            )}
          </div>
        )}

        {/* Tenant Bank Account Display when Transfer selected */}
        {paymentMethod === "transfer" && totals.totalAmount > 0 && (
          <div className="rounded-2xl border border-navy-200 bg-navy-50/60 p-3 text-xs">
            {tenant.payment_account_number ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-bold text-navy-900">
                    <Landmark className="h-3.5 w-3.5 text-accent-600" />
                    {tenant.payment_bank_name || "Transfer Bank"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPaymentDisplayModal("transfer")}
                    className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2 py-1 text-[10px] font-bold text-white hover:bg-navy-800"
                  >
                    <Maximize2 className="h-2.5 w-2.5" />
                    Besar
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-sm font-extrabold tabular-nums text-navy-900">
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
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-navy-800 ring-1 ring-slate-200 hover:bg-navy-100"
                  >
                    <Copy className="h-2.5 w-2.5" />
                    Salin
                  </button>
                </div>
                {tenant.payment_account_holder && (
                  <p className="text-[11px] text-slate-600">
                    a.n. <strong>{tenant.payment_account_holder}</strong>
                  </p>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-[11px] text-slate-600">
                <Landmark className="h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  No. rekening usaha belum diatur. Owner dapat mengaturnya di menu{" "}
                  <Link
                    href="/settings"
                    className="font-bold text-navy-800 underline"
                  >
                    Pengaturan
                  </Link>
                  .
                </span>
              </div>
            )}
          </div>
        )}

        {/* Quick Cash Section */}
        {paymentMethod === "cash" && totals.totalAmount > 0 && (
          <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50/80 p-2.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCashReceivedRaw(
                    new Intl.NumberFormat("id-ID").format(totals.totalAmount)
                  )
                }
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-[11px] font-bold tabular-nums transition",
                  cashReceived === totals.totalAmount
                    ? "border-navy-900 bg-navy-900 text-white"
                    : "border-navy-200 bg-white text-navy-800 hover:bg-navy-50"
                )}
              >
                Uang Pas
              </button>
              {quickCashSuggestions.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() =>
                    setCashReceivedRaw(
                      new Intl.NumberFormat("id-ID").format(amt)
                    )
                  }
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold tabular-nums transition",
                    cashReceived === amt
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  )}
                >
                  {amt >= 1000 ? `${amt / 1000}rb` : amt}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                  Rp
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={cashReceivedRaw}
                  onChange={(e) => {
                    const num = parseRupiahInput(e.target.value);
                    setCashReceivedRaw(
                      num > 0 ? new Intl.NumberFormat("id-ID").format(num) : ""
                    );
                  }}
                  placeholder={`Kosong = ${new Intl.NumberFormat("id-ID").format(totals.totalAmount)}`}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-sm font-bold tabular-nums outline-none focus:border-emerald-500"
                />
              </div>
              {cashReceivedRaw && (
                <div className="text-right">
                  <p className="text-[10px] font-medium text-slate-500">
                    Kembali
                  </p>
                  <p
                    className={cn(
                      "text-xs font-extrabold tabular-nums",
                      cashReceived >= totals.totalAmount
                        ? "text-emerald-700"
                        : "text-rose-600"
                    )}
                  >
                    {cashReceived >= totals.totalAmount
                      ? formatRupiah(changeAmount)
                      : "Kurang"}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Submit Checkout */}
        <button
          type="button"
          onClick={handleCheckout}
          disabled={cart.length === 0 || submitting || !subscriptionUsable}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent-500 px-4 py-3.5 text-sm font-extrabold text-white shadow-orange transition hover:bg-accent-600 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Memproses transaksi...
            </>
          ) : (
            <>
              <CreditCard className="h-4 w-4" />
              Bayar{" "}
              <span className="tabular-nums">
                {formatRupiah(totals.totalAmount)}
              </span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col lg:h-screen lg:flex-row">
      {/* Left: Catalog Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Toolbar */}
        <div className="border-b border-slate-200/80 bg-white px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama produk, SKU, atau barcode..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
              />
            </div>

            <button
              type="button"
              onClick={() => setBarcodeScannerOpen(true)}
              title="Scan barcode dengan kamera atau input manual (scanner USB/Bluetooth aktif otomatis)"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-navy-800"
            >
              <ScanBarcode className="h-3.5 w-3.5 text-accent-400" />
              <span className="hidden sm:inline">Scan Barcode</span>
            </button>

            <button
              type="button"
              onClick={handleCopyMenuLink}
              title="Salin link katalog menu online untuk pelanggan"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-navy-800 transition hover:bg-navy-50"
            >
              <Link2 className="h-3.5 w-3.5 text-accent-500" />
              <span className="hidden sm:inline">Link Menu</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOnlineOrdersModalOpen(true);
                refreshOnlineOrders();
              }}
              className={cn(
                "relative inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition",
                onlineOrders.length > 0
                  ? "border-accent-300 bg-accent-50 text-accent-800 hover:bg-accent-100"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              )}
            >
              <Bell className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Pesanan Online</span>
              {onlineOrders.length > 0 && (
                <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-accent-500 px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-white">
                  {onlineOrders.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setShiftCashRaw(
                  shift
                    ? new Intl.NumberFormat("id-ID").format(
                        Number(shift.opening_cash || 0) +
                          Number(shift.cash_sales_total || 0)
                      )
                    : ""
                );
                setShiftModalOpen(true);
              }}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition",
                shift
                  ? "border-navy-200 bg-navy-50 text-navy-800 hover:bg-navy-100"
                  : "border-accent-200 bg-accent-50 text-accent-800 hover:bg-accent-100"
              )}
            >
              <Clock className="h-3.5 w-3.5" />
              {shift ? "Shift Aktif · Tutup" : "Buka Shift"}
            </button>
          </div>

          {/* Category Filter Pills */}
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
            {initialCategories.map((cat) => (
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
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto p-4 pb-28 sm:p-5 lg:pb-6">
          {filteredProducts.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
              <p className="text-sm font-bold text-slate-700">
                Produk tidak ditemukan
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Coba kata kunci lain atau tambahkan produk baru di menu Produk.
              </p>
              <Link
                href="/products"
                className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Kelola Produk
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((product) => {
                const status = getStockStatus(
                  product.stock_qty,
                  product.low_stock_threshold,
                  product.track_stock
                );
                const qtyInCart = cartQtyMap.get(product.id) ?? 0;
                const tag = getColorTagStyle(product.color_tag);
                const outOfStock =
                  product.track_stock && product.stock_qty <= 0;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => addToCart(product)}
                    disabled={outOfStock}
                    className={cn(
                      "group relative flex flex-col justify-between rounded-2xl border bg-white p-3.5 text-left shadow-soft transition active:scale-[0.98]",
                      highlightedProductId === product.id
                        ? "border-emerald-500 bg-emerald-50/40 ring-4 ring-emerald-500/25 scale-[1.02]"
                        : qtyInCart > 0
                        ? "border-accent-500 ring-2 ring-accent-500/20"
                        : "border-slate-200/80 hover:border-navy-300 hover:shadow-card",
                      outOfStock && "cursor-not-allowed opacity-55"
                    )}
                  >
                    {qtyInCart > 0 && (
                      <span className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-accent-500 px-1.5 text-xs font-extrabold tabular-nums text-white shadow-sm">
                        {qtyInCart}
                      </span>
                    )}

                    <div>
                      {product.image_url ? (
                        <div className="relative mb-2.5 aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-100 bg-slate-50">
                          <img
                            src={product.image_url}
                            alt={product.name}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                          <div className="absolute right-1.5 top-1.5">
                            <StockStatusBadge status={status} />
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-1.5">
                          <span
                            className={cn(
                              "inline-flex h-8 w-8 items-center justify-center rounded-xl text-xs font-extrabold uppercase",
                              tag.bg,
                              tag.text
                            )}
                          >
                            {product.name.slice(0, 2)}
                          </span>
                          <StockStatusBadge status={status} />
                        </div>
                      )}

                      <h3
                        className={cn(
                          "line-clamp-2 text-sm font-bold leading-snug text-slate-900",
                          !product.image_url && "mt-3"
                        )}
                      >
                        {product.name}
                      </h3>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-400">
                        {product.sku ? `${product.sku} · ` : ""}
                        {product.track_stock
                          ? `Stok ${product.stock_qty}`
                          : "Tanpa batas stok"}
                      </p>
                    </div>

                    <p className="mt-3 text-base font-extrabold tabular-nums text-navy-900">
                      {formatRupiah(product.price)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Desktop/Tablet Split-Screen Cart */}
      <aside className="hidden w-[360px] shrink-0 border-l border-slate-200/80 bg-white lg:block xl:w-[390px]">
        {renderCartPanel()}
      </aside>

      {/* Mobile Floating Cart Bar */}
      {totalItemsCount > 0 && (
        <div className="fixed inset-x-3 bottom-[4.75rem] z-30 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-navy-900 px-4 py-3 text-white shadow-float active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 min-w-7 items-center justify-center rounded-xl bg-accent-500 px-2 text-xs font-extrabold tabular-nums text-white">
                {totalItemsCount}
              </span>
              <span className="text-sm font-bold">Lihat Keranjang & Bayar</span>
            </div>
            <span className="text-sm font-extrabold tabular-nums">
              {formatRupiah(totals.totalAmount)}
            </span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Sheet Cart */}
      <Modal
        open={mobileCartOpen}
        onClose={() => setMobileCartOpen(false)}
        size="md"
        sheetOnMobile
      >
        <div className="-mx-5 -my-4 max-h-[82vh]">{renderCartPanel()}</div>
      </Modal>

      {/* Quick-Add Customer Modal */}
      <Modal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        title="Tambah Pelanggan Cepat"
        subtitle="Nomor WA otomatis dirapikan ke format 628..."
        size="sm"
      >
        <form onSubmit={handleQuickAddCustomer} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Nama Pelanggan
            </label>
            <input
              type="text"
              required
              autoFocus
              value={newCustName}
              onChange={(e) => setNewCustName(e.target.value)}
              placeholder="Contoh: Sinta Dewi"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Nomor WhatsApp
            </label>
            <input
              type="tel"
              value={newCustPhone}
              onChange={(e) => setNewCustPhone(e.target.value)}
              placeholder="081234567890"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-500 focus:bg-white"
            />
            {normalizeWhatsAppNumber(newCustPhone) && (
              <p className="mt-1 text-xs font-medium text-emerald-600 tabular-nums">
                Tersimpan sebagai: {normalizeWhatsAppNumber(newCustPhone)}
              </p>
            )}
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCustomerModalOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingCustomer}
              className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {savingCustomer ? "Menyimpan..." : "Simpan & Pilih"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Open / Close Shift Modal */}
      <Modal
        open={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        title={shift ? "Tutup Shift Kasir" : "Buka Shift Kasir"}
        subtitle={
          shift
            ? `Dibuka sejak ${formatDateTimeID(shift.opened_at)}`
            : "Catat modal uang tunai awal di laci kasir."
        }
        size="sm"
      >
        <form onSubmit={handleShiftSubmit} className="space-y-4">
          {shift && (
            <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Modal awal</span>
                <span className="font-bold tabular-nums text-slate-800">
                  {formatRupiah(shift.opening_cash)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Penjualan tunai shift</span>
                <span className="font-bold tabular-nums text-emerald-700">
                  {formatRupiah(shift.cash_sales_total)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm">
                <span className="font-semibold text-slate-700">
                  Seharusnya di laci
                </span>
                <span className="font-extrabold tabular-nums text-slate-900">
                  {formatRupiah(
                    Number(shift.opening_cash || 0) +
                      Number(shift.cash_sales_total || 0)
                  )}
                </span>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              {shift ? "Uang Tunai Fisik di Laci (Rp)" : "Modal Awal Tunai (Rp)"}
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={shiftCashRaw}
              onChange={(e) => {
                const n = parseRupiahInput(e.target.value);
                setShiftCashRaw(
                  n > 0 ? new Intl.NumberFormat("id-ID").format(n) : "0"
                );
              }}
              placeholder="Contoh: 200.000"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              value={shiftNotes}
              onChange={(e) => setShiftNotes(e.target.value)}
              placeholder={
                shift ? "Contoh: Selisih Rp 0, uang disetor" : "Contoh: Shift pagi"
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShiftModalOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingShift}
              className={cn(
                "flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60",
                shift
                  ? "bg-slate-900 hover:bg-slate-800"
                  : "bg-emerald-600 hover:bg-emerald-700"
              )}
            >
              {savingShift
                ? "Menyimpan..."
                : shift
                ? "Tutup Shift"
                : "Buka Shift"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Checkout Success Modal */}
      <Modal
        open={Boolean(receiptResult)}
        onClose={() => setReceiptResult(null)}
        size="md"
      >
        {receiptResult && (
          <div className="space-y-5 text-center">
            <div>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h2 className="mt-3 text-xl font-extrabold text-slate-900">
                {receiptIsOffline
                  ? "Tersimpan Offline!"
                  : "Pembayaran Berhasil!"}
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-500">
                {receiptResult.invoice_number} ·{" "}
                {PAYMENT_METHOD_LABELS[receiptResult.payment_method]}
              </p>
              {receiptIsOffline && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left text-[11px] leading-relaxed text-amber-900">
                  <strong>Struk Sementara (Offline):</strong> Nomor{" "}
                  <code className="font-mono font-bold">
                    {receiptResult.invoice_number}
                  </code>{" "}
                  dan pengurangan stok disimpan di perangkat ini. Transaksi akan
                  otomatis disinkronkan ke server saat koneksi internet kembali
                  aktif.
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-4 text-left text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Total Tagihan</span>
                <span className="font-extrabold tabular-nums text-slate-900">
                  {formatRupiah(receiptResult.total_amount)}
                </span>
              </div>
              <div className="mt-1 flex justify-between text-slate-600">
                <span>Dibayar</span>
                <span className="font-semibold tabular-nums">
                  {formatRupiah(receiptResult.cash_received)}
                </span>
              </div>
              {receiptResult.payment_method === "cash" && (
                <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5">
                  <span className="font-semibold text-emerald-700">
                    Kembalian
                  </span>
                  <span className="text-base font-extrabold tabular-nums text-emerald-700">
                    {formatRupiah(receiptResult.change_amount)}
                  </span>
                </div>
              )}
              {receiptResult.customer_name && (
                <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2 text-xs text-slate-500">
                  <span>Pelanggan</span>
                  <Badge variant="emerald">{receiptResult.customer_name}</Badge>
                </div>
              )}
            </div>

            {/* Optional WA Number Input */}
            <div className="text-left">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nomor WhatsApp untuk Kirim Nota
              </label>
              <input
                type="tel"
                value={receiptWaPhone}
                onChange={(e) => setReceiptWaPhone(e.target.value)}
                placeholder="081234567890 (opsional, bisa pilih kontak di WA)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-500"
              />
              {normalizeWhatsAppNumber(receiptWaPhone) && (
                <p className="mt-1 text-[11px] font-medium text-emerald-600 tabular-nums">
                  Akan dikirim ke: {normalizeWhatsAppNumber(receiptWaPhone)}
                </p>
              )}
            </div>

            {/* Pilihan Ukuran Kertas Cetak */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 text-left">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Format Cetak Nota
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { value: "thermal58", label: "58mm", icon: Receipt },
                    { value: "thermal80", label: "80mm", icon: Receipt },
                    { value: "a4", label: "Kertas A4", icon: FileText },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = paperSize === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPaperSize(opt.value)}
                      className={cn(
                        "flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-bold transition",
                        active
                          ? "border-navy-900 bg-navy-900 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-navy-50"
                      )}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleSendWaWithPhoto}
                disabled={sendingWaPhoto}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-accent-500 px-4 py-3 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600 disabled:opacity-60"
              >
                {sendingWaPhoto ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MessageCircle className="h-4 w-4" />
                )}
                Kirim WA + Foto
              </button>
              <button
                type="button"
                onClick={() =>
                  printableReceiptData &&
                  printReceiptInPlace(printableReceiptData, paperSize)
                }
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-navy-200 bg-white px-4 py-3 text-sm font-bold text-navy-800 transition hover:bg-navy-50"
              >
                <Printer className="h-4 w-4" />
                Cetak Nota
              </button>
            </div>

            <button
              type="button"
              onClick={handleDownloadReceiptPhoto}
              disabled={downloadingPhoto}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-navy-800 transition hover:bg-navy-50 disabled:opacity-60"
            >
              {downloadingPhoto ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Unduh Foto Nota (PNG)
            </button>

            <button
              type="button"
              onClick={() => setReceiptResult(null)}
              className="w-full rounded-2xl bg-navy-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-navy-800"
            >
              Transaksi Baru
            </button>
          </div>
        )}
      </Modal>

      {/* Customer-Facing Large QRIS / Bank Transfer Modal */}
      <Modal
        open={Boolean(paymentDisplayModal)}
        onClose={() => setPaymentDisplayModal(null)}
        title={
          paymentDisplayModal === "qris"
            ? `Scan QRIS · ${tenant.name}`
            : `Transfer Bank · ${tenant.name}`
        }
        subtitle="Tunjukkan layar ini ke pelanggan untuk melakukan pembayaran."
        size="sm"
      >
        <div className="space-y-4 text-center">
          <div className="rounded-2xl border border-accent-200 bg-accent-50/70 px-4 py-3">
            <p className="text-[11px] font-semibold text-accent-800">
              Total Tagihan
            </p>
            <p className="text-2xl font-extrabold tabular-nums text-navy-900">
              {formatRupiah(totals.totalAmount)}
            </p>
          </div>

          {paymentDisplayModal === "qris" && tenant.payment_qris_url && (
            <div className="mx-auto w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-soft">
              <img
                src={tenant.payment_qris_url}
                alt={`QRIS ${tenant.name}`}
                className="h-auto w-full object-contain"
              />
            </div>
          )}

          {paymentDisplayModal === "transfer" && tenant.payment_account_number && (
            <div className="space-y-2 rounded-2xl border border-navy-200 bg-navy-50/70 p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-navy-500">
                {tenant.payment_bank_name || "Transfer Bank"}
              </p>
              <p className="font-mono text-2xl font-extrabold tabular-nums text-navy-900">
                {tenant.payment_account_number}
              </p>
              {tenant.payment_account_holder && (
                <p className="text-xs text-slate-600">
                  a.n. <strong className="text-navy-900">{tenant.payment_account_holder}</strong>
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(
                    tenant.payment_account_number || ""
                  );
                  toast.success("Nomor rekening disalin!");
                }}
                className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Nomor Rekening
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setPaymentDisplayModal(null)}
            className="w-full rounded-2xl bg-slate-100 px-4 py-2.5 text-sm font-bold text-navy-900 hover:bg-slate-200"
          >
            Tutup
          </button>
        </div>
      </Modal>

      {/* Incoming Online Orders Modal */}
      <Modal
        open={onlineOrdersModalOpen}
        onClose={() => setOnlineOrdersModalOpen(false)}
        title={`Pesanan Online Masuk (${onlineOrders.length})`}
        subtitle="Muat pesanan pelanggan dari link menu ke keranjang kasir untuk memproses pembayaran & cetak nota."
        size="lg"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="truncate font-mono text-slate-600">
              {storefrontUrl}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setMenuQrModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-accent-500 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-accent-600"
              >
                <QrCode className="h-3 w-3" />
                QR Menu
              </button>
              <button
                type="button"
                onClick={handleCopyMenuLink}
                className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-navy-800"
              >
                <Copy className="h-3 w-3" />
                Salin
              </button>
              <button
                type="button"
                disabled={loadingOrders}
                onClick={refreshOnlineOrders}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy-800 hover:bg-navy-50"
              >
                <RefreshCw
                  className={cn("h-3 w-3", loadingOrders && "animate-spin")}
                />
                Refresh
              </button>
            </div>
          </div>

          {onlineOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
              Belum ada pesanan online baru yang menunggu diproses.
            </div>
          ) : (
            <div className="max-h-[58vh] space-y-2.5 overflow-y-auto pr-1">
              {onlineOrders.map((order) => {
                const waUrl = buildWhatsAppUrl(
                  order.customer_phone,
                  `Halo ${order.customer_name}, pesanan ${order.order_code} di ${tenant.name} sebesar ${formatRupiah(
                    order.total_amount
                  )} sedang kami proses.`
                );
                return (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-soft space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-navy-900">
                            {order.order_code}
                          </span>
                          <Badge variant="orange">
                            {ORDER_TYPE_LABELS[order.order_type]}
                          </Badge>
                          <Badge variant="navy">
                            {PAYMENT_METHOD_LABELS[order.payment_method]}
                          </Badge>
                        </div>
                        <p className="mt-1 text-sm font-bold text-slate-900">
                          {order.customer_name} ·{" "}
                          <span className="font-medium tabular-nums text-slate-500">
                            {formatPhoneDisplay(order.customer_phone)}
                          </span>
                        </p>
                        <p className="text-[11px] tabular-nums text-slate-400">
                          {formatDateTimeID(order.created_at)}
                        </p>
                      </div>
                      <p className="text-base font-extrabold tabular-nums text-accent-600">
                        {formatRupiah(order.total_amount)}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700 space-y-1">
                      {(order.items ?? []).map((it, idx) => (
                        <div
                          key={`${order.id}-${it.product_id}-${idx}`}
                          className="flex justify-between gap-2"
                        >
                          <span>
                            {it.qty}× {it.name}
                          </span>
                          <span className="font-semibold tabular-nums">
                            {formatRupiah(it.line_total)}
                          </span>
                        </div>
                      ))}
                      {order.notes && (
                        <p className="border-t border-slate-200 pt-1 text-[11px] italic text-slate-500">
                          Catatan: {order.notes}
                        </p>
                      )}
                      {(order.delivery_address || order.delivery_maps_url) && (
                        <div className="border-t border-slate-200 pt-1.5 text-[11px] text-navy-900 space-y-1">
                          {order.delivery_address && (
                            <p className="flex items-start gap-1">
                              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-accent-500" />
                              <span>
                                <strong>Alamat Antar:</strong>{" "}
                                {order.delivery_address}
                              </span>
                            </p>
                          )}
                          {order.delivery_maps_url && (
                            <a
                              href={order.delivery_maps_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-bold text-accent-600 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Buka Titik Lokasi di Google Maps
                            </a>
                          )}
                        </div>
                      )}
                      {order.payment_proof_url && (
                        <div className="border-t border-slate-200 pt-1.5">
                          <a
                            href={order.payment_proof_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
                          >
                            <Eye className="h-3 w-3" />
                            Lihat Bukti Transfer QRIS
                          </a>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadOnlineOrderToCart(order)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent-500 px-3 py-2 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        Muat ke Kasir
                      </button>
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WA Pelanggan
                      </a>
                      <button
                        type="button"
                        disabled={cancelingOrderId === order.id}
                        onClick={() => handleCancelOnlineOrder(order)}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        Batalkan
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* QR / Barcode Katalog Menu Modal */}
      <MenuQrModal
        open={menuQrModalOpen}
        onClose={() => setMenuQrModalOpen(false)}
        businessName={tenant.name}
        businessSlug={tenant.slug}
        businessAddress={tenant.address}
        businessLogoUrl={tenant.logo_url}
        menuUrl={storefrontUrl}
      />

      {/* Camera Barcode Scanner Modal */}
      <BarcodeScannerModal
        open={barcodeScannerOpen}
        onClose={() => setBarcodeScannerOpen(false)}
        closeOnScan={false}
        cooldownMs={800}
        title="Scan Barcode di Kasir"
        subtitle="Scan beruntun otomatis masuk keranjang (EAN-13, EAN-8, UPC, Code-128, QR)."
        onScan={(code) => {
          handleBarcodeScanned(code);
        }}
      />

      {/* Unmatched Barcode Modal (Quick Assign / Create New Product) */}
      <Modal
        open={Boolean(unmatchedBarcode)}
        onClose={() => {
          if (!assigningBarcode) setUnmatchedBarcode(null);
        }}
        title="Barcode Belum Terdaftar"
        subtitle="Hubungkan kode ini ke produk yang sudah ada, atau buat produk baru."
        size="sm"
      >
        {unmatchedBarcode && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-accent-200 bg-accent-50/70 px-4 py-3 text-center">
              <p className="text-[11px] font-bold uppercase tracking-wide text-accent-700">
                Kode Terbaca
              </p>
              <p className="mt-0.5 font-mono text-lg font-extrabold text-navy-900">
                {unmatchedBarcode}
              </p>
            </div>

            <form
              onSubmit={handleAssignBarcodeToProduct}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Pilih produk yang sudah ada untuk dipasang barcode ini:
                </label>
                <select
                  required
                  value={assignProductId}
                  onChange={(e) => setAssignProductId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium outline-none focus:border-accent-500 focus:bg-white"
                >
                  <option value="">-- Pilih Produk --</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.barcode ? ` (sudah: ${p.barcode})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={assigningBarcode || !assignProductId}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {assigningBarcode && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Simpan Barcode &amp; Masukkan Keranjang
              </button>
            </form>

            <div className="border-t border-slate-100 pt-3 flex gap-2">
              <Link
                href={`/products?barcode=${encodeURIComponent(
                  unmatchedBarcode
                )}`}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent-500 px-3 py-2.5 text-xs font-bold text-white shadow-orange hover:bg-accent-600"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Produk Baru
              </Link>
              <button
                type="button"
                onClick={() => setUnmatchedBarcode(null)}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
