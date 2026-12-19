import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert, Store, Terminal } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import {
  AdminClient,
  type AdminOverviewData,
  type AdminPaymentsPayload,
} from "@/components/admin/AdminClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/admin/login");
  }

  const { data: isAdmin, error: checkError } = await supabase.rpc(
    "is_platform_admin"
  );

  // Jika migrasi 0004 belum dijalankan atau akun belum terdaftar sebagai admin developer
  if (checkError || !isAdmin) {
    const setupSql = `INSERT INTO public.platform_admins (user_id, email, note)
SELECT id, email, 'Developer utama'
FROM auth.users
WHERE email = '${user.email ?? "lavepos@gmail.com"}'
ON CONFLICT (user_id) DO NOTHING;`;

    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-4 py-12">
        <div className="w-full max-w-xl rounded-3xl border border-white/15 bg-white p-7 shadow-float sm:p-9">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-50 text-accent-600 ring-1 ring-accent-200">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-navy-900">
                Akses Khusus Admin Developer
              </h1>
              <p className="text-xs text-slate-500">
                Login sebagai: <strong className="text-navy-800">{user.email}</strong>
              </p>
            </div>
          </div>

          <p className="mt-5 text-sm leading-relaxed text-slate-600">
            {checkError
              ? "Tabel/fungsi Admin Developer belum tersedia di Supabase. Jalankan migrasi 0004_platform_admin.sql terlebih dahulu."
              : "Akun Anda belum didaftarkan ke tabel platform_admins. Jalankan perintah SQL di bawah ini di Supabase SQL Editor untuk mengaktifkan akses Admin Developer:"}
          </p>

          <div className="mt-4 overflow-hidden rounded-2xl bg-navy-950 p-4 text-left text-xs text-navy-100">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-accent-400">
              <Terminal className="h-3.5 w-3.5" />
              SQL Editor Supabase
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap font-mono leading-relaxed text-white">
              {setupSql}
            </pre>
          </div>

          <div className="mt-6 flex flex-wrap gap-2.5">
            <Link
              href="/pos"
              className="inline-flex items-center gap-2 rounded-xl border border-navy-200 bg-white px-4 py-2.5 text-sm font-bold text-navy-800 hover:bg-navy-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Kembali ke Kasir
            </Link>
            <a
              href="/admin"
              className="inline-flex items-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
            >
              <Store className="h-4 w-4" />
              Coba Muat Ulang
            </a>
          </div>
        </div>
      </div>
    );
  }

  const [
    { data: overview, error: overviewError },
    { data: usersAndLogs },
    { data: paymentsMeta },
  ] = await Promise.all([
    supabase.rpc("admin_get_overview"),
    supabase.rpc("admin_get_users_and_logs"),
    supabase.rpc("admin_get_subscription_payments"),
  ]);

  if (overviewError || !overview) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-card">
          <p className="text-sm font-bold text-rose-700">
            Gagal memuat data Admin Developer
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {overviewError?.message || "Silakan coba beberapa saat lagi."}
          </p>
          <Link
            href="/pos"
            className="mt-4 inline-flex rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white"
          >
            Kembali ke Kasir
          </Link>
        </div>
      </div>
    );
  }

  return (
    <AdminClient
      adminEmail={user.email || ""}
      initialData={overview as AdminOverviewData}
      initialPlatformMeta={
        (usersAndLogs as {
          admin_role?: "superadmin" | "support";
          users?: Array<{
            user_id: string;
            email: string;
            created_at: string;
            last_sign_in_at: string | null;
            is_platform_admin: boolean;
            platform_role: string | null;
            memberships: Array<{
              tenant_id: string;
              tenant_name: string;
              role: string;
              is_active: boolean;
            }>;
          }>;
          logs?: Array<{
            id: string;
            admin_email: string | null;
            action: string;
            target_type: string;
            target_id: string | null;
            details: Record<string, unknown>;
            created_at: string;
          }>;
        }) ?? null
      }
      initialPaymentsMeta={(paymentsMeta as AdminPaymentsPayload | null) ?? null}
    />
  );
}
