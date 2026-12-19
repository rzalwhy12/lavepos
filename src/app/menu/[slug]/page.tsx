import Link from "next/link";
import { Store } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import type { PublicStorefrontData } from "@/types/database";
import { StorefrontClient } from "@/components/storefront/StorefrontClient";

export const dynamic = "force-dynamic";

export default async function PublicMenuPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  let storefront: PublicStorefrontData | null = null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_public_storefront", {
      p_slug: slug,
    });
    if (!error && data) {
      storefront = data as PublicStorefrontData;
    }
  } catch {
    storefront = null;
  }

  if (!storefront) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200/80 bg-white p-8 text-center shadow-card">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-50 text-navy-400">
            <Store className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-lg font-extrabold text-navy-900">
            Halaman Menu Tidak Tersedia
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Tautan menu toko tidak ditemukan atau pemesanan online sedang
            dinonaktifkan oleh pemilik usaha.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center justify-center rounded-2xl bg-navy-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-navy-800"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    );
  }

  return <StorefrontClient data={storefront} />;
}
