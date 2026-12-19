import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  generateVerificationToken,
  sendPasswordResetEmail,
} from "@/lib/mailer";

const bodySchema = z.object({
  email: z.string().email("Format email tidak valid."),
});

const GENERIC_SUCCESS_MESSAGE =
  "Jika email tersebut terdaftar di LavePOS, tautan untuk mengatur ulang kata sandi sudah dikirim ke kotak masuk Anda.";

export async function POST(request: Request) {
  try {
    const json = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: "Masukkan alamat email yang valid." },
        { status: 400 }
      );
    }

    const targetEmail = parsed.data.email.trim().toLowerCase();
    const { plainToken, tokenHash } = generateVerificationToken();
    const expiresMinutes = 30;

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("issue_password_reset_token", {
      p_email: targetEmail,
      p_token_hash: tokenHash,
      p_expires_minutes: expiresMinutes,
      p_cooldown_seconds: 60,
    });

    if (error) {
      console.error("[forgot-password] RPC error:", error.message);
      const isMissingMigration = error.message.includes(
        "issue_password_reset_token"
      );
      return NextResponse.json(
        {
          ok: false,
          message: isMissingMigration
            ? "Fitur reset kata sandi belum diaktifkan di database. Jalankan migrasi 0018_password_reset_tokens.sql di Supabase SQL Editor."
            : "Tidak dapat memproses permintaan reset kata sandi saat ini.",
        },
        { status: 500 }
      );
    }

    const result = (data ?? {}) as {
      status?: string;
      retry_after?: number;
    };

    if (result.status === "cooldown") {
      return NextResponse.json(
        {
          ok: false,
          code: "cooldown",
          retryAfter: result.retry_after ?? 60,
          message: `Tunggu ${result.retry_after ?? 60} detik sebelum meminta email reset kata sandi lagi.`,
        },
        { status: 429 }
      );
    }

    // Jika email tidak ditemukan, tetap kembalikan pesan sukses generik (anti-enumerasi email)
    if (result.status !== "issued") {
      return NextResponse.json({
        ok: true,
        message: GENERIC_SUCCESS_MESSAGE,
      });
    }

    const appUrl = (
      process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
    ).replace(/\/+$/, "");

    const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(plainToken)}`;

    const mailRes = await sendPasswordResetEmail(
      targetEmail,
      resetUrl,
      expiresMinutes
    );

    if (!mailRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          message:
            mailRes.error ||
            "Gagal mengirim email reset kata sandi. Coba beberapa saat lagi.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: GENERIC_SUCCESS_MESSAGE,
    });
  } catch (err) {
    console.error("[forgot-password] unexpected:", err);
    return NextResponse.json(
      { ok: false, message: "Terjadi kesalahan server." },
      { status: 500 }
    );
  }
}
