import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { hashVerificationToken } from "@/lib/mailer";

const bodySchema = z.object({
  token: z.string().min(16, "Token verifikasi tidak valid."),
});

export async function POST(request: Request) {
  try {
    const json = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { status: "invalid", message: "Tautan verifikasi tidak valid." },
        { status: 400 }
      );
    }

    const tokenHash = hashVerificationToken(parsed.data.token);
    const supabase = await createClient();

    const { data, error } = await supabase.rpc("verify_email_token", {
      p_token_hash: tokenHash,
    });

    if (error) {
      console.error("[verify-email] RPC error:", error.message);
      return NextResponse.json(
        { status: "error", message: "Gagal memverifikasi email saat ini." },
        { status: 500 }
      );
    }

    const status = (data as { status?: string; email?: string })?.status;
    const email = (data as { email?: string })?.email ?? null;

    if (status === "verified") {
      return NextResponse.json({
        status: "verified",
        email,
        message: "Email Anda berhasil diverifikasi! Akun siap digunakan.",
      });
    }

    if (status === "used") {
      return NextResponse.json(
        {
          status: "used",
          message:
            "Tautan verifikasi ini sudah pernah digunakan. Silakan masuk ke akun Anda.",
        },
        { status: 409 }
      );
    }

    if (status === "expired") {
      return NextResponse.json(
        {
          status: "expired",
          message:
            "Tautan verifikasi sudah kedaluwarsa. Minta kirim ulang tautan baru di bawah ini.",
        },
        { status: 410 }
      );
    }

    return NextResponse.json(
      {
        status: "invalid",
        message: "Tautan verifikasi tidak ditemukan atau sudah tidak berlaku.",
      },
      { status: 404 }
    );
  } catch (err) {
    console.error("[verify-email] unexpected:", err);
    return NextResponse.json(
      { status: "error", message: "Terjadi kesalahan server." },
      { status: 500 }
    );
  }
}
