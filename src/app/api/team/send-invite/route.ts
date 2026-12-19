import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { sendTeamInvitationEmail } from "@/lib/mailer";

const bodySchema = z.object({
  tenantId: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string().nullable().optional(),
  role: z.enum(["admin", "cashier"]),
  token: z.string().min(16),
  businessName: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const json = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: "Data undangan tidak valid." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { ok: false, message: "Sesi berakhir. Silakan login kembali." },
        { status: 401 }
      );
    }

    // Pastikan pemanggil benar-benar owner di tenant terkait
    const { data: role } = await supabase.rpc("get_user_tenant_role", {
      p_tenant_id: parsed.data.tenantId,
    });

    if (role !== "owner") {
      return NextResponse.json(
        { ok: false, message: "Hanya Pemilik (owner) yang dapat mengirim undangan tim." },
        { status: 403 }
      );
    }

    const appUrl = (
      process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
    ).replace(/\/+$/, "");
    const inviteUrl = `${appUrl}/invite/${encodeURIComponent(parsed.data.token)}`;

    const mailRes = await sendTeamInvitationEmail({
      to: parsed.data.email,
      businessName: parsed.data.businessName,
      role: parsed.data.role,
      inviteUrl,
      displayName: parsed.data.displayName,
    });

    if (!mailRes.ok) {
      return NextResponse.json(
        { ok: false, message: mailRes.error || "Gagal mengirim email undangan." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, inviteUrl });
  } catch (err) {
    console.error("[send-invite] unexpected:", err);
    return NextResponse.json(
      { ok: false, message: "Terjadi kesalahan server saat mengirim undangan." },
      { status: 500 }
    );
  }
}
