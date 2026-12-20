import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Coffee,
  FileText,
  Headset,
  Link2,
  MessageCircle,
  Printer,
  QrCode,
  ReceiptText,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  TrendingUp,
  UserCog,
  Users,
  Utensils,
  Zap,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { formatRupiah } from "@/lib/format";
import { buildSupportWhatsAppUrl, SUPPORT_WA_DISPLAY } from "@/lib/constants";
import type { Plan } from "@/types/database";

type LandingPlan = Pick<
  Plan,
  | "code"
  | "name"
  | "description"
  | "price_monthly"
  | "max_products"
  | "max_members"
  | "features"
>;

const FALLBACK_PLANS: LandingPlan[] = [
  {
    code: "starter",
    name: "Starter",
    description: "Cocok untuk UMKM, kedai kopi, laundry, atau toko baru.",
    price_monthly: 49000,
    max_products: 200,
    max_members: 3,
    features: [
      "Maksimal 200 barang/menu & 3 akun karyawan",
      "Kasir cepat 3 ketukan, rekap laci & cetak struk",
      "Kirim nota digital & foto struk ke WA pembeli",
      "Stok otomatis & hitung modal resep per porsi",
      "Link & QR katalog toko, QRIS & rekening sendiri",
      "Pajak usaha, laporan untung bersih PDF & Excel",
    ],
  },
  {
    code: "pro",
    name: "Pro",
    description: "Untuk usaha berkembang dengan produk dan tim lebih banyak.",
    price_monthly: 99000,
    max_products: null,
    max_members: 15,
    features: [
      "Barang & foto menu tanpa batas",
      "Hingga 15 akun karyawan (Pemilik, Admin, Kasir)",
      "Link & QR katalog toko, QRIS & rekening sendiri",
      "Catat pelanggan setia & riwayat belanja lengkap",
      "Laporan untung bersih, cetak PDF & unduh Excel",
      "Bantuan admin WA lebih diprioritaskan",
    ],
  },
];

const BUSINESS_TYPES = [
  { label: "Kopi & Kafe", icon: Coffee },
  { label: "Resto & Warung", icon: Utensils },
  { label: "Toko Retail", icon: ShoppingBag },
  { label: "Bakery & Kue", icon: Store },
  { label: "Barbershop", icon: Scissors },
  { label: "Jasa & Laundry", icon: Sparkles },
];

const ALL_FEATURES = [
  {
    icon: Zap,
    category: "Kasir Cepat",
    title: "Kasir Super Cepat & Anti Antre",
    desc: "Cari barang dalam sekejap, kasih diskon sekali ketuk, tombol uang pas biar nggak salah hitung kembalian, plus rekap uang laci saat buka/tutup kasir.",
  },
  {
    icon: Printer,
    category: "Cetak Struk",
    title: "Cetak Struk Rapi Berlogo Toko",
    desc: "Tinggal pilih kertas struk kecil (58mm/80mm) atau kertas A4—langsung tercetak rapi pakai logo usaha Anda tanpa ribet buka halaman baru.",
  },
  {
    icon: MessageCircle,
    category: "Nota WA",
    title: "Kirim Struk & Foto Nota ke WA",
    desc: "Nggak punya printer? Tenang! Kirim rincian belanja beserta foto struk yang rapi dan link nota langsung ke WhatsApp pembeli.",
  },
  {
    icon: QrCode,
    category: "Pembayaran",
    title: "Bayar Pakai QRIS & Rekening Sendiri",
    desc: "Cukup pasang foto QRIS dan nomor rekening usaha sekali saja. Tiap pembeli mau bayar non-tunai, QRIS layar besar & nomor rekening langsung muncul di kasir.",
  },
  {
    icon: Link2,
    category: "Pesan Online",
    title: "Link & QR Katalog Toko (Pesan dari HP)",
    desc: "Bagikan 1 link ke WhatsApp/IG atau unduh & cetak poster barcode (QR) untuk ditempel di meja. Pembeli tinggal scan, pilih menu, lalu pesanan masuk ke kasir.",
  },
  {
    icon: Boxes,
    category: "Stok Otomatis",
    title: "Stok Barang & Bahan Selalu Terpantau",
    desc: "Stok langsung berkurang tiap ada yang laku. Beli bahan per kilo atau liter otomatis dihitung per gram/ml, lengkap dengan tanda saat stok hampir habis.",
  },
  {
    icon: Calculator,
    category: "Hitung Modal",
    title: "Hitung Modal & Untung Otomatis",
    desc: "Bisa isi modal barang langsung atau pakai takaran resep per porsi. Sebelum jualan, Anda langsung tahu berapa modal dan perkiraan untungnya.",
  },
  {
    icon: ReceiptText,
    category: "Pajak Usaha",
    title: "Pajak Usaha Tinggal Aktifkan",
    desc: "Mau pakai pajak resto/PB1 atau PPN? Tinggal nyalakan dan atur persennya—bisa ditambahkan di akhir atau sudah masuk di harga jual.",
  },
  {
    icon: BarChart3,
    category: "Laporan",
    title: "Tahu Untung Bersih, Cetak PDF & Excel",
    desc: "Catat semua biaya harian (listrik, sewa, gaji) dan lihat uang masuk, modal, sampai untung bersih tiap hari. Bisa dicetak jadi PDF atau unduh ke Excel.",
  },
  {
    icon: Users,
    category: "Pelanggan",
    title: "Catat Pelanggan Setia Otomatis",
    desc: "Simpan nama & nomor WA pembeli langsung dari kasir. Lihat siapa pelanggan paling sering belanja supaya gampang kasih promo atau kirim nota.",
  },
  {
    icon: UserCog,
    category: "Karyawan",
    title: "Bagi Tugas Karyawan Lebih Aman",
    desc: "Tambah akun untuk Admin atau Kasir dengan mudah. Kasir fokus melayani jualan, sementara laporan untung dan pengaturan toko hanya bisa dilihat pemilik.",
  },
  {
    icon: Smartphone,
    category: "Praktis",
    title: "Pasang di HP & Bantuan Admin WA",
    desc: "Pasang LavePOS di layar utama HP, tablet, atau laptop biar buka kasir makin cepat. Kalau butuh bantuan, tinggal chat admin kami di WhatsApp.",
  },
];

const FAQS = [
  {
    q: "Apakah benar bisa coba gratis 14 hari tanpa kartu kredit?",
    a: "Ya! Saat mendaftar usaha baru di LavePOS, masa trial gratis 14 hari langsung aktif. Setelah login pertama, Anda cukup melengkapi logo & profil usaha, dan bisa langsung mencoba transaksi.",
  },
  {
    q: "Bagaimana cara kerja Link & QR Katalog Toko (Pesan dari HP)?",
    a: "Setiap usaha otomatis punya 1 link katalog dan poster QR (barcode) yang bisa langsung diunduh atau dicetak untuk diletakkan di meja. Pembeli tinggal scan dari kamera HP atau klik link di WA/Instagram, pilih barang, lihat QRIS/rekening toko Anda, lalu kirim pesanan yang otomatis masuk ke layar kasir.",
  },
  {
    q: "Printer apa saja yang didukung LavePOS?",
    a: "LavePOS mendukung cetak langsung tanpa membuka tab baru ke printer Thermal 58mm, Thermal 80mm, maupun kertas A4. Anda tinggal memilih ukuran kertas di modal pembayaran.",
  },
  {
    q: "Bagaimana cara menghitung modal (HPP) otomatis dari bahan baku?",
    a: "Masukkan bahan baku di halaman Stok (beli per kg atau liter otomatis dihitung ke gram/ml, dan harga rata-ratanya ikut diperbarui jika harga belanja berubah). Saat menambah menu di halaman Produk, pilih mode Komposisi / Resep lalu isi takaran per porsi untuk melihat total modal & perkiraan untung secara otomatis.",
  },
  {
    q: "Apakah laporan keuangan bisa dicetak ke PDF dan ekspor CSV?",
    a: "Bisa! Pada halaman Laporan Keuangan, Anda bisa memilih rentang tanggal (Hari Ini, 7/30/90 hari, atau kustom), lalu menekan tombol 'Cetak PDF' (format A4 rapi), 'CSV Harian', atau 'CSV Transaksi'.",
  },
  {
    q: "Bagaimana cara kerja kirim foto nota lewat WhatsApp?",
    a: "Di HP, tombol Kirim WA + Foto langsung melampirkan gambar struk dan teks ringkasan ke WhatsApp pembeli. Di laptop/komputer, gambar otomatis disalin & diunduh sehingga Anda tinggal tekan Ctrl+V di WhatsApp Web.",
  },
  {
    q: "Apakah data usaha saya aman dari usaha lain?",
    a: "Sangat aman. Data penjualan, stok, dan keuangan toko Anda tersimpan aman serta terpisah sepenuhnya dari toko lain. Anda juga bisa mengatur apa saja yang boleh diakses oleh Admin dan Kasir.",
  },
];

type ComparisonRow =
  | {
    type: "bool";
    label: string;
    hint?: string;
  }
  | {
    type: "custom";
    label: string;
    hint?: string;
    render: (plan: LandingPlan) => string;
  };

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    type: "custom",
    label: "Harga Langganan Bulanan",
    render: (plan) => `${formatRupiah(plan.price_monthly)} / bln`,
  },
  {
    type: "custom",
    label: "Kapasitas Produk / Menu",
    hint: "Jumlah item aktif yang bisa dijual",
    render: (plan) =>
      plan.max_products !== null && plan.max_products !== undefined
        ? `Maks. ${plan.max_products} produk`
        : "Tanpa batas (∞)",
  },
  {
    type: "custom",
    label: "Jumlah Akun Tim (Owner, Admin, Kasir)",
    hint: "Kelola shift & batasi akses per role",
    render: (plan) =>
      plan.max_members !== null && plan.max_members !== undefined
        ? `Hingga ${plan.max_members} akun`
        : "Tanpa batas (∞)",
  },
  {
    type: "custom",
    label: "Skala Usaha Ideal",
    render: (plan) =>
      plan.code === "starter"
        ? "UMKM rintisan (1–3 kru)"
        : "Usaha berkembang & katalog besar",
  },
  {
    type: "bool",
    label: "Kasir Cepat, Diskon & Rekap Uang Laci",
  },
  {
    type: "bool",
    label: "Cetak Struk Kasir & Kirim Foto Nota via WA",
  },
  {
    type: "bool",
    label: "Bayar Pakai QRIS & Nomor Rekening Sendiri",
  },
  {
    type: "bool",
    label: "Link & QR Katalog Toko (Unduh & Cetak Poster Meja)",
  },
  {
    type: "bool",
    label: "Stok Otomatis & Hitung Modal Resep",
  },
  {
    type: "bool",
    label: "Foto Menu & Logo Usaha di Nota",
  },
  {
    type: "bool",
    label: "Pajak Usaha Mudah Diatur",
  },
  {
    type: "bool",
    label: "Laporan Untung Bersih, Grafik, Cetak PDF & Unduh Excel (CSV)",
  },
  {
    type: "bool",
    label: "Simpan Data & Riwayat Pelanggan Setia",
  },
  {
    type: "bool",
    label: "Bisa Dipasang di Layar HP, Tablet & Laptop",
  },
  {
    type: "custom",
    label: `Dukungan Technical Support WA (${SUPPORT_WA_DISPLAY})`,
    render: (plan) => (plan.code === "starter" ? "Standar" : "Prioritas"),
  },
];

export default async function HomePage() {
  let plans: LandingPlan[] = FALLBACK_PLANS;

  if (getSupabaseEnv().isConfigured) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        redirect("/pos");
      }

      const { data: dbPlans } = await supabase
        .from("plans")
        .select(
          "code, name, description, price_monthly, max_products, max_members, features"
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true });

      if (dbPlans && dbPlans.length > 0) {
        plans = dbPlans as LandingPlan[];
      }
    } catch {
      // Tetap tampilkan landing page bila env/network belum siap
    }
  }

  return (
    <div className="min-h-screen bg-white text-navy-900">
      {/* Sticky Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <img
              src="/lavepos-logo-wide.png"
              alt="LavePOS — Sistem Kasir & Usaha"
              className="h-9 w-auto object-contain"
            />
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-semibold text-navy-700 md:flex">
            <a href="#fitur" className="transition hover:text-accent-600">
              Fitur
            </a>
            <a href="#usaha" className="transition hover:text-accent-600">
              Jenis Usaha
            </a>
            <a href="#harga" className="transition hover:text-accent-600">
              Harga &amp; Paket
            </a>
            <a href="#faq" className="transition hover:text-accent-600">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="rounded-xl px-4 py-2 text-sm font-bold text-navy-800 transition hover:bg-navy-50"
            >
              Masuk
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-4 py-2 text-sm font-bold text-white shadow-orange transition hover:bg-accent-600"
            >
              Coba Gratis
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* HERO SECTION (2-Column Qasir Pro style) */}
      <section className="relative overflow-hidden bg-gradient-to-b from-canvas via-white to-white pb-16 pt-12 sm:pb-24 sm:pt-16">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-accent-100/60 blur-3xl" />
        <div className="pointer-events-none absolute -left-24 top-20 h-80 w-80 rounded-full bg-navy-100/70 blur-3xl" />

        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-12">
          {/* Left Copy */}
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-navy-200/70 bg-white/95 py-1.5 pl-1.5 pr-4 shadow-[0_8px_24px_-8px_rgba(11,23,48,0.18)] ring-1 ring-navy-900/[0.04] backdrop-blur">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-navy-950 to-navy-800 px-3 py-1 text-[11px] font-extrabold tracking-wide text-white shadow-sm">
                <Sparkles className="h-3 w-3 text-accent-400" />
                Lave<span className="text-accent-400">POS</span>
              </span>
              <span className="h-1.5 w-1.5 rounded-full bg-accent-500" />
              <span className="text-xs font-bold tracking-tight text-navy-800">
                Upgrade Cara Jualan UMKM
              </span>
            </div>

            <h1 className="mt-5 text-4xl font-extrabold leading-[1.12] tracking-tight text-navy-900 sm:text-5xl">
              Kelola kasir, stok, menu online &amp;{" "}
              <span className="text-accent-500">untung bersih</span> dalam satu
              aplikasi.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Catat jualan cuma 3 ketukan, terima bayar QRIS &amp; transfer
              langsung ke rekening sendiri, punya link &amp; poster QR katalog
              toko yang bisa diunduh biar pembeli tinggal scan &amp; pesan dari
              HP, stok &amp; modal terhitung otomatis, sampai cetak laporan PDF
              dan kirim struk ke WhatsApp.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/register"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-accent-500 px-7 py-3.5 text-base font-bold text-white shadow-orange transition hover:bg-accent-600"
              >
                Mulai Trial Gratis 14 Hari
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#harga"
                className="inline-flex items-center justify-center rounded-2xl border border-navy-200 bg-white px-7 py-3.5 text-base font-bold text-navy-900 shadow-soft transition hover:bg-navy-50"
              >
                Bandingkan Paket
              </a>
            </div>

            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-accent-500" />
                Tanpa kartu kredit
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-accent-500" />
                Bisa dipasang di layar HP &amp; komputer
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-accent-500" />
                Link &amp; QR katalog siap cetak
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-accent-500" />
                HPP resep &amp; laporan PDF
              </span>
            </div>
          </div>

          {/* Right Product Preview Mockup */}
          <div className="relative lg:col-span-6">
            <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-float">
              {/* Mockup Navy Top Bar */}
              <div className="flex items-center justify-between bg-navy-900 px-5 py-3 text-white">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-xs font-bold text-navy-100">
                    Kopi Senja · Kasir LavePOS
                  </span>
                </div>
                <span className="rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[10px] font-bold text-accent-300">
                  SHIFT AKTIF
                </span>
              </div>

              {/* Mockup Split POS */}
              <div className="grid gap-4 p-4 sm:grid-cols-12 sm:p-5">
                <div className="grid grid-cols-2 gap-2.5 sm:col-span-7">
                  {[
                    { name: "Es Kopi Susu", price: "Rp 18.000", tag: "Aman", qty: 2 },
                    { name: "Matcha Latte", price: "Rp 24.000", tag: "Menipis", qty: 0 },
                    { name: "Croissant Butter", price: "Rp 22.000", tag: "Aman", qty: 1 },
                    { name: "Americano Iced", price: "Rp 15.000", tag: "Aman", qty: 0 },
                  ].map((item) => (
                    <div
                      key={item.name}
                      className={`relative rounded-2xl border p-3 ${item.qty > 0
                          ? "border-accent-400 bg-accent-50/40 ring-1 ring-accent-300"
                          : "border-slate-200 bg-white"
                        }`}
                    >
                      {item.qty > 0 && (
                        <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent-500 text-[10px] font-extrabold text-white">
                          {item.qty}
                        </span>
                      )}
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[9px] font-bold ${item.tag === "Aman"
                            ? "bg-navy-50 text-navy-700"
                            : "bg-accent-100 text-accent-700"
                          }`}
                      >
                        {item.tag}
                      </span>
                      <p className="mt-2 text-xs font-bold text-navy-900">
                        {item.name}
                      </p>
                      <p className="mt-1 text-xs font-extrabold tabular-nums text-navy-900">
                        {item.price}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Mockup Cart */}
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-canvas p-3.5 sm:col-span-5">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Ringkasan Nota
                    </p>
                    <div className="mt-2.5 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-600">2× Es Kopi Susu</span>
                        <span className="font-bold tabular-nums">36.000</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">1× Croissant</span>
                        <span className="font-bold tabular-nums">22.000</span>
                      </div>
                      <div className="flex justify-between border-t border-dashed border-slate-300 pt-1.5 text-sm font-extrabold text-navy-900">
                        <span>Total</span>
                        <span className="tabular-nums text-accent-600">
                          Rp 58.000
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 space-y-1.5">
                    <div className="rounded-xl bg-accent-500 py-2 text-center text-xs font-bold text-white shadow-orange">
                      Bayar · QRIS / Transfer / Tunai
                    </div>
                    <div className="flex items-center justify-center gap-1 rounded-xl bg-navy-900 py-1.5 text-[10px] font-bold text-white">
                      <Printer className="h-3 w-3 text-accent-400" />
                      Thermal 58/80mm · A4
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Floating Badges */}
            <div className="absolute -bottom-5 -left-3 hidden items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-card sm:flex">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-accent-400">
                <TrendingUp className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[10px] font-semibold text-slate-400">
                  Laba Bersih Hari Ini
                </p>
                <p className="text-sm font-extrabold tabular-nums text-navy-900">
                  +Rp 1.480.000
                </p>
              </div>
            </div>

            <div className="absolute -right-2 -top-4 hidden items-center gap-2 rounded-2xl bg-accent-500 px-3.5 py-2 text-xs font-bold text-white shadow-orange sm:flex">
              <MessageCircle className="h-4 w-4" />
              Kirim WA + Foto Nota
            </div>
          </div>
        </div>
      </section>

      {/* STATS STRIP */}
      <section className="border-y border-slate-100 bg-navy-900 py-10 text-white">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 text-center sm:px-6 md:grid-cols-4">
          {[
            { val: "3 Ketukan", label: "Layani pembeli super cepat" },
            { val: "14 Hari", label: "Coba gratis semua fitur" },
            { val: "Struk & PDF", label: "Cetak struk kasir & laporan" },
            { val: "QR & Link", label: "Scan meja & pesan dari HP" },
          ].map((s) => (
            <div key={s.label}>
              <p className="text-2xl font-extrabold tabular-nums text-accent-400 sm:text-3xl">
                {s.val}
              </p>
              <p className="mt-1 text-xs font-medium text-navy-200 sm:text-sm">
                {s.label}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* JENIS USAHA */}
      <section id="usaha" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-accent-600">
            Cocok untuk Berbagai Usaha
          </p>
          <h2 className="mt-2 text-2xl font-extrabold text-navy-900 sm:text-3xl">
            Dirancang fleksibel mengikuti ritme toko Anda
          </h2>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {BUSINESS_TYPES.map((b) => {
            const Icon = b.icon;
            return (
              <div
                key={b.label}
                className="flex flex-col items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-canvas p-4 text-center transition hover:border-navy-200 hover:bg-white hover:shadow-soft"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900 text-accent-400">
                  <Icon className="h-5 w-5" />
                </div>
                <span className="text-xs font-bold text-navy-900">
                  {b.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* SEMUA FITUR LENGKAP (12 Fitur) */}
      <section id="fitur" className="bg-canvas py-16 sm:py-20">
        <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-accent-600">
              12 Fitur Lengkap LavePOS
            </p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              Semua yang bikin jualan makin lancar, tanpa bikin pusing
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
              Dirancang dengan bahasa sederhana supaya pemilik usaha dan kasir
              bisa langsung pakai di hari pertama tanpa perlu pelatihan panjang.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ALL_FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-card"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-navy-900 text-accent-400">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full bg-accent-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-700 ring-1 ring-inset ring-accent-200/80">
                      {f.category}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-extrabold text-navy-900">
                    {f.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {f.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* KEUNGGULAN KEAMANAN & NOTA DIGITAL */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="grid gap-6 md:grid-cols-3">
          {[
            {
              icon: FileText,
              title: "Link Nota Digital untuk Pembeli",
              desc: "Setiap transaksi otomatis punya link nota yang rapi—bisa dibuka pembeli dari HP, disimpan jadi gambar, atau dicetak ulang kapan saja.",
            },
            {
              icon: ShieldCheck,
              title: "Data Usaha Aman & Terpisah",
              desc: "Data penjualan, stok, dan keuangan toko Anda tersimpan aman serta terpisah sepenuhnya dari toko lain.",
            },
            {
              icon: Headset,
              title: `Technical Support WA ${SUPPORT_WA_DISPLAY}`,
              desc: "Butuh bantuan setup logo, printer thermal, QRIS, atau konfirmasi pembayaran paket? Tim Admin LavePOS siap dihubungi langsung via WA.",
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-navy-900">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* PRICING / PACKAGES + COMPARISON TABLE */}
      <section id="harga" className="bg-canvas py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-accent-600">
              Harga &amp; Perbandingan Paket
            </p>
            <h2 className="mt-2 text-3xl font-extrabold text-navy-900 sm:text-4xl">
              Pilih paket sesuai skala usaha Anda
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Semua akun baru otomatis mendapatkan{" "}
              <strong className="text-navy-900">trial gratis 14 hari</strong>{" "}
              tanpa kartu kredit.
            </p>
          </div>

          {/* Pricing Cards */}
          <div
            className={`mt-10 grid gap-6 ${plans.length >= 3 ? "md:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-2"
              }`}
          >
            {plans.map((plan) => {
              const isPro = plan.code === "pro";
              const productQuota =
                plan.max_products !== null && plan.max_products !== undefined
                  ? `Maks. ${plan.max_products} produk`
                  : "Produk tanpa batas";
              const memberQuota =
                plan.max_members !== null && plan.max_members !== undefined
                  ? `Hingga ${plan.max_members} akun tim`
                  : "Anggota tanpa batas";

              return (
                <div
                  key={plan.code}
                  className={`relative flex flex-col justify-between rounded-3xl p-7 sm:p-8 ${isPro
                      ? "bg-navy-900 text-white shadow-float ring-2 ring-accent-500"
                      : "border border-slate-200 bg-white text-navy-900 shadow-card"
                    }`}
                >
                  {isPro && (
                    <span className="absolute -top-3.5 right-6 rounded-full bg-accent-500 px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-orange">
                      Paling Populer
                    </span>
                  )}

                  <div>
                    <h3 className="text-xl font-extrabold">{plan.name}</h3>
                    <p
                      className={`mt-1 text-sm ${isPro ? "text-navy-200" : "text-slate-500"
                        }`}
                    >
                      {plan.description}
                    </p>

                    <div className="mt-6 flex items-baseline gap-1.5">
                      <span
                        className={`text-3xl font-extrabold tabular-nums sm:text-4xl ${isPro ? "text-accent-400" : "text-navy-900"
                          }`}
                      >
                        {formatRupiah(plan.price_monthly)}
                      </span>
                      <span
                        className={`text-sm font-medium ${isPro ? "text-navy-200" : "text-slate-500"
                          }`}
                      >
                        / bulan
                      </span>
                    </div>

                    {/* Quota Highlight Pills */}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-bold ${isPro
                            ? "bg-white/10 text-accent-300 ring-1 ring-white/15"
                            : "bg-navy-50 text-navy-800 ring-1 ring-navy-200/70"
                          }`}
                      >
                        {productQuota}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-bold ${isPro
                            ? "bg-white/10 text-accent-300 ring-1 ring-white/15"
                            : "bg-navy-50 text-navy-800 ring-1 ring-navy-200/70"
                          }`}
                      >
                        {memberQuota}
                      </span>
                    </div>

                    <ul className="mt-6 space-y-3 text-sm">
                      {(plan.features ?? []).map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${isPro
                                ? "bg-accent-500/20 text-accent-400"
                                : "bg-accent-50 text-accent-600"
                              }`}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </span>
                          <span
                            className={
                              isPro ? "text-navy-50" : "text-slate-700"
                            }
                          >
                            {feat}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    href="/register"
                    className={`mt-8 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-bold transition ${isPro
                        ? "bg-accent-500 text-white shadow-orange hover:bg-accent-600"
                        : "bg-navy-900 text-white hover:bg-navy-800"
                      }`}
                  >
                    Coba Gratis 14 Hari
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              );
            })}
          </div>

          {/* Side-by-Side Comparison Table */}
          <div className="mt-14">
            <div className="mb-5 text-center">
              <h3 className="text-xl font-extrabold text-navy-900 sm:text-2xl">
                Perbandingan Lengkap Antar Paket
              </h3>
              <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                Lihat perbedaan kuota dan layanan di setiap paket LavePOS secara
                transparan.
              </p>
            </div>

            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-card">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90">
                      <th className="px-5 py-4 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                        Fitur &amp; Kapasitas
                      </th>
                      {plans.map((plan) => {
                        const isPro = plan.code === "pro";
                        return (
                          <th
                            key={plan.code}
                            className={`px-5 py-4 text-center ${isPro ? "bg-accent-50/70" : ""
                              }`}
                          >
                            <div className="inline-flex flex-col items-center gap-1">
                              {isPro && (
                                <span className="rounded-full bg-accent-500 px-2.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                                  Rekomendasi
                                </span>
                              )}
                              <span className="text-sm font-extrabold text-navy-900">
                                {plan.name}
                              </span>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {COMPARISON_ROWS.map((row) => (
                      <tr
                        key={row.label}
                        className="transition hover:bg-slate-50/50"
                      >
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-navy-900">
                            {row.label}
                          </p>
                          {row.hint && (
                            <p className="text-[11px] text-slate-400">
                              {row.hint}
                            </p>
                          )}
                        </td>
                        {plans.map((plan) => {
                          const isPro = plan.code === "pro";
                          return (
                            <td
                              key={`${row.label}-${plan.code}`}
                              className={`px-5 py-3.5 text-center ${isPro ? "bg-accent-50/40" : ""
                                }`}
                            >
                              {row.type === "bool" ? (
                                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/80">
                                  <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                                </span>
                              ) : (
                                <span
                                  className={`text-xs font-extrabold tabular-nums sm:text-sm ${isPro ? "text-accent-700" : "text-navy-900"
                                    }`}
                                >
                                  {row.render(plan)}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <p className="mt-4 text-center text-xs text-slate-500">
              Semua paket mendapatkan masa{" "}
              <strong className="text-navy-900">Trial Gratis 14 Hari</strong>{" "}
              penuh dan pembayaran mudah melalui Transfer Bank / QRIS dengan
              verifikasi Admin.
            </p>
          </div>
        </div>
      </section>

      {/* FAQ ACCORDION */}
      <section id="faq" className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-accent-600">
            Pertanyaan Umum
          </p>
          <h2 className="mt-2 text-2xl font-extrabold text-navy-900 sm:text-3xl">
            Masih ada pertanyaan?
          </h2>
        </div>

        <div className="mt-8 space-y-3">
          {FAQS.map((item) => (
            <details
              key={item.q}
              className="group rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-soft open:border-navy-200"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-bold text-navy-900 sm:text-base">
                {item.q}
                <ChevronDown className="h-5 w-5 shrink-0 text-accent-500 transition group-open:rotate-180" />
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <div className="rounded-3xl bg-gradient-to-br from-navy-900 via-navy-800 to-navy-700 p-8 text-center text-white shadow-float sm:p-14">
          <h2 className="mx-auto max-w-2xl text-2xl font-extrabold sm:text-4xl">
            Siap bikin kasir lebih rapi dan tahu untung bersih setiap hari?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-navy-200 sm:text-base">
            Daftar kurang dari 1 menit, aktifkan trial gratis 14 hari, dan
            langsung coba transaksi pertama Anda.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/register"
              className="inline-flex items-center gap-2 rounded-2xl bg-accent-500 px-8 py-3.5 text-base font-bold text-white shadow-orange transition hover:bg-accent-600"
            >
              Mulai Gratis Sekarang
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center rounded-2xl border border-white/20 bg-white/10 px-8 py-3.5 text-base font-bold text-white transition hover:bg-white/20"
            >
              Masuk ke Akun
            </Link>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <img
            src="/lavepos-logo-wide.png"
            alt="LavePOS"
            className="h-7 w-auto object-contain"
          />
          <p className="text-xs text-slate-500">
            © {new Date().getFullYear()} LavePOS — Sistem Kasir &amp; Usaha Modern UMKM Indonesia.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-semibold text-navy-700">
            <a
              href={buildSupportWhatsAppUrl(
                "Halo Technical Support LavePOS, saya ingin bertanya mengenai LavePOS."
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-700 hover:text-emerald-800"
            >
              Technical Support WA: {SUPPORT_WA_DISPLAY}
            </a>
            <Link href="/login" className="hover:text-accent-600">
              Masuk
            </Link>
            <Link href="/register" className="hover:text-accent-600">
              Daftar
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
