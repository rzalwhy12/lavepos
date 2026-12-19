import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  generateVerificationToken,
  sendVerificationEmail,
} from "@/lib/mailer";

const bodySchema = z.object({
  email: z.string().email("Format email tidak valid.").optional(),
});

const GENERIC_SUCCESS_MESSAGE =
  "Jika email tersebut terdaftar dan belum terverifikasi, kami telah mengirimkan tautan verifikasi baru. Cek kotak masuk atau folder spam Anda.";

export async function POST(request: Request) {
  try {
    const json = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: "Format email tidak valid." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    let targetEmail = parsed.data.email?.trim().toLowerCase() ?? "";

    // Jika body kosong, ambil email dari sesi user yang sedang login
    if (!targetEmail) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      targetEmail = user?.email?.trim().toLowerCase() ?? "";
    }

    if (!targetEmail) {
      return NextResponse.json(
        { ok: false, message: "Masukkan alamat email Anda." },
        { status: 400 }
      );
    }

    const { plainToken, tokenHash } = generateVerificationToken();
    const expiresMinutes = 60;

    const { data, error } = await supabase.rpc(
      "issue_email_verification_token",
      {
        p_email: targetEmail,
        p_token_hash: tokenHash,
        p_expires_minutes: expiresMinutes,
        p_cooldown_seconds: 60,
      }
    );

    if (error) {
      console.error("[send-verification] RPC error:", error.message);
      return NextResponse.json(
        { ok: false, message: "Tidak dapat memproses permintaan verifikasi saat ini." },
        { status: 500 }
      );
    }

    const result = (data ?? {}) as {
      status?: string;
      retry_after?: number;
    };

    console.log("[send-verification] email:", targetEmail, "rpc_status:", result.status);

    if (result.status === "cooldown") {
      return NextResponse.json(
        {
          ok: false,
          code: "cooldown",
          retryAfter: result.retry_after ?? 60,
          message: `Tunggu ${result.retry_after ?? 60} detik sebelum meminta email verifikasi lagi.`,
        },
        { status: 429 }
      );
    }

    // Untuk not_found / already_verified, selalu balas sukses generik agar tidak membocorkan status email
    if (result.status !== "issued") {
      return NextResponse.json({
        ok: true,
        message: GENERIC_SUCCESS_MESSAGE,
      });
    }

    const appUrl = (
      process.env.NEXT_PUBLIC_APP_URL ||
      new URL(request.url).origin
    ).replace(/\/+$/, "");

    const verifyUrl = `${appUrl}/verify-email?token=${encodeURIComponent(plainToken)}`;

    const mailRes = await sendVerificationEmail(
      targetEmail,
      verifyUrl,
      expiresMinutes
    );

    if (!mailRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          message:
            mailRes.error || "Gagal mengirim email verifikasi. Coba beberapa saat lagi.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: GENERIC_SUCCESS_MESSAGE,
    });
  } catch (err) {
    console.error("[send-verification] unexpected:", err);
    return NextResponse.json(
      { ok: false, message: "Terjadi kesalahan server." },
      { status: 500 }
    );
  }
}
