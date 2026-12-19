# LavePOS

Aplikasi web SaaS **POS multi-tenant** berbasis **Next.js (App Router, TypeScript, Tailwind CSS)** dan **Supabase (Auth + PostgreSQL + RLS)** dengan fokus pada 4 pilar utama + CRM & Nota WhatsApp:

1. **Kasir (POS)** — 3-tap checkout, pencarian produk/SKU cepat, diskon simpel (`Rp` / `%`), tombol uang pas & pecahan cepat, pilih/tambah pelanggan cepat (*quick-add*), buka/tutup shift, **undo toast**, nota digital `/r/[token]`, dan tombol **Kirim Nota WA**.
2. **Manajemen Stok** — stok masuk (kulakan), stok berkurang otomatis saat checkout *paid*, stok opname singkat dengan alasan, dan badge status (`Aman`, `Menipis`, `Habis`).
3. **Pajak Sederhana** — pengaturan per usaha (`tax_enabled`, `tax_name`, `tax_rate`, `tax_mode`: `exclusive` | `inclusive`), snapshot pajak di setiap transaksi, dan rekap pajak terkumpul.
4. **Laporan Keuangan Sederhana** — pencatatan pengeluaran (`expenses`), kartu metrik (Omzet Bersih, HPP/Modal, Biaya Operasional, Laba Bersih, Pajak Terkumpul), grafik harian Omzet vs Laba, dan ekspor CSV.

## Prasyarat
- **Node.js** versi `20 LTS` atau lebih baru
- Akun & project **Supabase** (gratis untuk development)

## 1. Setup Environment (`.env.local`)
Salin `.env.example` menjadi `.env.local`, lalu isi dari **Supabase Dashboard → Project Settings → API**:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> **Catatan keamanan:** Jangan pernah menaruh `SUPABASE_SERVICE_ROLE_KEY` di variabel berawalan `NEXT_PUBLIC_` atau mengirimkannya ke browser.

## 2. Menjalankan Migrasi Database Supabase
### Opsi A — Supabase SQL Editor (paling cepat)
1. Buka **Supabase Dashboard → SQL Editor → New Query**.
2. Salin seluruh isi file `supabase/migrations/0001_initial_schema.sql`.
3. Tempel lalu klik **Run**.

### Opsi B — Supabase CLI
```bash
npm install -g supabase
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

Migrasi ini akan membuat:
- 12 tabel: `plans`, `tenants`, `tenant_members`, `subscriptions`, `categories`, `products`, `customers`, `shifts`, `transactions`, `transaction_items`, `stock_movements`, `expenses`
- Seed 2 paket bulanan (`Starter` Rp 49.000/bln & `Pro` Rp 99.000/bln)
- Row-Level Security (RLS) di semua tabel bisnis
- 4 RPC PostgreSQL:
  - `create_tenant_onboarding` (buat usaha + trial 14 hari + contoh produk opsional)
  - `create_pos_transaction` (checkout atomik: validasi akses & langganan, hitung diskon/pajak/total di server, potong stok + `stock_movements`, update agregat customer)
  - `adjust_product_stock` (stok masuk kulakan & stok opname atomik)
  - `get_public_receipt` (baca nota digital publik `/r/[token]` tanpa membuka tabel `transactions`)

### Pengaturan Auth yang Disarankan (untuk development)
Di **Supabase Dashboard → Authentication → Providers → Email**, Anda dapat mematikan *Confirm email* sementara selama uji coba lokal agar user yang daftar di `/register` langsung masuk ke `/pos`. (Jika *Confirm email* tetap aktif, tambahkan URL `http://localhost:3000/auth/callback` ke **Redirect URLs** di Authentication → URL Configuration.)

## 3. Install & Jalankan Aplikasi
```bash
npm install
npm run dev
```
Buka `http://localhost:3000`, daftar akun usaha baru di `/register` (aktif trial 14 hari otomatis + opsi isi 9 contoh produk).

## 4. Verifikasi Type Check & Production Build
```bash
npm run typecheck
npm run lint
npm run build
```

## Struktur Utama Proyek
```text
src/
├── app/
│   ├── (auth)/login & register
│   ├── (dashboard)/
│   │   ├── pos/          # Kasir 3-tap, shift, quick-add customer, modal WA
│   │   ├── products/     # Katalog produk, HPP, harga jual, kategori
│   │   ├── stock/        # Stok masuk, opname, riwayat mutasi
│   │   ├── customers/    # CRM, tag, normalisasi WA, riwayat belanja
│   │   ├── expenses/     # Pencatatan biaya operasional
│   │   ├── reports/      # Kartu metrik, grafik Recharts, pajak, ekspor CSV
│   │   └── settings/     # Profil usaha, pajak exclusive/inclusive, langganan
│   ├── auth/callback/    # Handler konfirmasi Supabase Auth
│   ├── r/[token]/        # Halaman nota digital publik siap cetak / share WA
│   └── page.tsx          # Landing page LavePOS
├── components/           # UI primitives, AppShell, dan client modules
├── lib/                  # Supabase clients, format Rupiah, WA helper, tax helper
└── types/database.ts     # Tipe TypeScript sesuai skema PostgreSQL
supabase/
└── migrations/0001_initial_schema.sql
```
