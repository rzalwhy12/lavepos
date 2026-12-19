import Link from "next/link";
import { FileX2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import {
  InviteAcceptClient,
  type InvitationPreview,
} from "@/components/settings/InviteAcceptClient";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const supabase = await createClient();

  const [{ data: preview }, { data: authData }] = await Promise.all([
    supabase.rpc("get_invitation_preview", { p_token: token }),
    supabase.auth.getUser(),
  ]);

  if (!preview) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-card">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <FileX2 className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-lg font-extrabold text-navy-900">
            Undangan Tidak Ditemukan
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Pastikan link undangan tim yang Anda buka sudah benar.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center justify-center rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-bold text-white"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    );
  }

  return (
    <InviteAcceptClient
      token={token}
      preview={preview as InvitationPreview}
      currentUserEmail={authData.user?.email ?? null}
    />
  );
}
