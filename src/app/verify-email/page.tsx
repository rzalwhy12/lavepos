import React, { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { VerifyEmailClient } from "@/components/auth/VerifyEmailClient";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage() {
  let sessionEmail: string | null = null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    sessionEmail = user?.email ?? null;
  } catch {
    sessionEmail = null;
  }

  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-slate-500">
          Memuat halaman verifikasi...
        </div>
      }
    >
      <VerifyEmailClient sessionEmail={sessionEmail} />
    </Suspense>
  );
}
