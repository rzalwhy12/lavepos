import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  Coffee,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Printer,
  ReceiptText,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  Utensils,
  Zap,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { formatRupiah } from "@/lib/format";
import type { Plan } from "@/types/database";

const FALLBACK_PLANS: Pick<
  Plan,
  "code" | "name" | "description" | "price_monthly" | "features"
>[] = [
  {
    code: "starter",
    name: "Starter",
    description: "Cocok untuk UMKM, kedai kopi, laundry, atau toko baru.",
    price_monthly: 49000,
    features: [
      "Kasir 3-tap checkout & shift kasir",
      "Nota digital WA + kirim foto nota PNG",
      "Cetak langsung Thermal 58/80mm & A4",
      "Manajemen stok & peringatan menipis",
      "Pajak sederhana & laporan laba bersih",
    ],
  },
  {
    code: "pro",
    name: "Pro",
    description: "Untuk usaha berkembang dengan produk dan tim lebih banyak.",
    price_monthly: 99000,
    features: [
      "Produk tanpa batas + upload foto menu",
      "Hingga 15 akun kasir & admin",
      "CRM pelanggan, tag & riwayat belanja",
      "Logo usaha tampil di sidebar & nota",
      "Ekspor CSV harian & transaksi lengkap",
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

const FAQS = [
  {
    q: "Apakah benar bisa coba gratis 14 hari tanpa kartu kredit?",
    a: "Ya! Saat mendaftar usaha baru di LavePOS, masa trial gratis 14 hari langsung aktif. Anda juga bisa memilih otomatis mengisi contoh produk agar bisa langsung mencoba kasir.",
  },
  {
    q: "Printer apa saja yang didukung LavePOS?",
    a: "LavePOS mendukung cetak langsung tanpa membuka tab baru ke printer Thermal 58mm, Thermal 80mm, maupun kertas A4. Anda tinggal memilih ukuran kertas di modal pembayaran.",
  },
  {
    q: "Bagaimana cara kerja kirim foto nota lewat WhatsApp?",
    a: "Di HP, tombol Kirim WA + Foto langsung melampirkan foto nota PNG tajam dan teks ringkasan ke WhatsApp. Di laptop/desktop, gambar otomatis disalin & diunduh sehingga Anda tinggal tekan Ctrl+V di WhatsApp Web.",
  },
  {
    q: "Bisa dipakai di HP, tablet, dan laptop sekaligus?",
    a: "Tentu. Tampilan LavePOS otomatis menyesuaikan: split-screen katalog & keranjang di tablet/laptop, serta tombol keranjang melayang dengan bottom sheet yang nyaman di layar HP.",
  },
  {
    q: "Apakah data usaha saya aman dari usaha lain?",
    a: "Sangat aman. Setiap tabel dilindungi Row-Level Security (RLS) PostgreSQL berbasis tenant dan role (Pemilik, Admin, Kasir). Seluruh perhitungan transaksi dan pajak dilakukan di server.",
  },
];

export default async function HomePage() {
  let plans = FALLBACK_PLANS;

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
        .select("code, name, description, price_monthly, features")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });

      if (dbPlans && dbPlans.length > 0) {
        plans = dbPlans as typeof FALLBACK_PLANS;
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
              Harga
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
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-200 bg-accent-50 px-3.5 py-1.5 text-xs font-bold text-accent-700">
              <Zap className="h-3.5 w-3.5 fill-accent-500 text-accent-500" />
              LavePOS · Upgrade Cara Jualan UMKM
            </span>

            <h1 className="mt-5 text-4xl font-extrabold leading-[1.12] tracking-tight text-navy-900 sm:text-5xl">
              Kelola kasir, stok, dan{" "}
              <span className="text-accent-500">untung bersih</span> jadi
              jauh lebih mudah.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Satu aplikasi kasir modern tanpa istilah akuntansi rumit.
              Checkout 3 ketukan, cetak nota Thermal/A4 tanpa buka tab baru, dan
              kirim foto nota langsung ke WhatsApp pelanggan.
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
                href="#fitur"
                className="inline-flex items-center justify-center rounded-2xl border border-navy-200 bg-white px-7 py-3.5 text-base font-bold text-navy-900 shadow-soft transition hover:bg-navy-50"
              >
                Lihat Fitur Lengkap
              </a>
            </div>

            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-accent-500" />
                Tanpa kartu kredit
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-accent-500" />
                Siap pakai di HP, tablet &amp; laptop
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-accent-500" />
                Bisa upload logo usaha sendiri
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
                      className={`relative rounded-2xl border p-3 ${
                        item.qty > 0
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
                        className={`inline-block rounded-full px-2 py-0.5 text-[9px] font-bold ${
                          item.tag === "Aman"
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
                      Bayar Sekarang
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
            { val: "3 Tap", label: "Checkout super cepat" },
            { val: "14 Hari", label: "Trial gratis semua fitur" },
            { val: "58/80/A4", label: "Cetak tanpa buka tab baru" },
            { val: "100% RLS", label: "Isolasi data multi-tenant" },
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

      {/* FITUR UTAMA (Alternating Spotlight ala Qasir Pro) */}
      <section id="fitur" className="bg-canvas py-16 sm:py-20">
        <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-accent-600">
              Fitur Unggulan LavePOS
            </p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              Semua yang dibutuhkan kasir, tanpa fitur yang bikin ribet
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Printer,
                title: "Kasir Cepat & Cetak Fleksibel",
                desc: "Pencarian produk/SKU instan, uang pas & pecahan cepat, serta cetak langsung ke Thermal 58mm, 80mm, atau A4 tanpa membuka tab baru.",
              },
              {
                icon: MessageCircle,
                title: "Kirim WA + Foto Nota PNG",
                desc: "Bagikan nota digital berformat teks + tautan /r/[token] beserta foto nota beresolusi tinggi langsung ke WhatsApp pelanggan.",
              },
              {
                icon: Boxes,
                title: "Manajemen Stok Otomatis",
                desc: "Stok berkurang otomatis saat transaksi lunas. Catat kulakan & stok opname cepat dengan badge status Aman, Menipis, dan Habis.",
              },
              {
                icon: ImageIcon,
                title: "Foto Menu & Logo Usaha",
                desc: "Unggah foto setiap menu agar kasir makin cepat mengenali produk, serta unggah logo usaha yang otomatis tampil di nota pelanggan.",
              },
              {
                icon: ReceiptText,
                title: "Pajak Sederhana (Inclusive/Exclusive)",
                desc: "Atur tarif pajak per usaha dengan mudah. Setiap transaksi menyimpan snapshot pajak sendiri sehingga laporan lama tidak berubah.",
              },
              {
                icon: BarChart3,
                title: "Laba Bersih & Ekspor CSV",
                desc: "Catat biaya operasional harian dan pantau Omzet Bersih, HPP, Pengeluaran, Pajak Terkumpul, Laba Bersih, hingga grafik harian.",
              },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-card"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-900 text-accent-400">
                    <Icon className="h-5 w-5" />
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

      {/* KEUNGGULAN KEAMANAN & CRM */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="grid gap-6 md:grid-cols-3">
          {[
            {
              icon: Users,
              title: "CRM & Normalisasi WA",
              desc: "Nomor 08... otomatis dirapikan ke 628... lengkap dengan tag pelanggan, total belanja, dan riwayat nota.",
            },
            {
              icon: FileText,
              title: "Nota Digital Publik",
              desc: "Setiap transaksi memiliki halaman /r/[token] rapi yang siap dibuka, diunduh sebagai PNG, atau dicetak ulang kapan saja.",
            },
            {
              icon: ShieldCheck,
              title: "Arsitektur Aman Multi-Tenant",
              desc: "Dilengkapi RLS PostgreSQL ketat, role Pemilik/Admin/Kasir, serta RPC transaksional atomik di sisi server.",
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

      {/* PRICING / PACKAGES */}
      <section id="harga" className="bg-canvas py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-accent-600">
              Harga Langganan Transparan
            </p>
            <h2 className="mt-2 text-3xl font-extrabold text-navy-900 sm:text-4xl">
              Pilih paket sesuai skala usaha Anda
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Semua akun baru otomatis mendapatkan{" "}
              <strong className="text-navy-900">trial gratis 14 hari</strong>.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {plans.map((plan) => {
              const isPro = plan.code === "pro";
              return (
                <div
                  key={plan.code}
                  className={`relative flex flex-col justify-between rounded-3xl p-7 sm:p-8 ${
                    isPro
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
                      className={`mt-1 text-sm ${
                        isPro ? "text-navy-200" : "text-slate-500"
                      }`}
                    >
                      {plan.description}
                    </p>

                    <div className="mt-6 flex items-baseline gap-1.5">
                      <span
                        className={`text-3xl font-extrabold tabular-nums sm:text-4xl ${
                          isPro ? "text-accent-400" : "text-navy-900"
                        }`}
                      >
                        {formatRupiah(plan.price_monthly)}
                      </span>
                      <span
                        className={`text-sm font-medium ${
                          isPro ? "text-navy-200" : "text-slate-500"
                        }`}
                      >
                        / bulan
                      </span>
                    </div>

                    <ul className="mt-6 space-y-3 text-sm">
                      {(plan.features ?? []).map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                              isPro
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
                    className={`mt-8 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-bold transition ${
                      isPro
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
              href="https://wa.me/6282327142922?text=Halo%20Technical%20Support%20LavePOS%2C%20saya%20ingin%20bertanya%20mengenai%20LavePOS."
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-700 hover:text-emerald-800"
            >
              Technical Support WA: 0823-2714-2922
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
