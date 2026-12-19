import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { hashVerificationToken } from "@/lib/mailer";

const postSchema = z.object({
  token: z.string().min(32, "Token tidak valid."),
  password: z.string().min(6, "Kata sandi minimal 6 karakter."),
});

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get("token")?.trim() ?? "";
    if (!token || token.length < 32) {
      return NextResponse.json(
        { ok: false, status: "invalid", message: "Tautan reset tidak valid." },
        { status: 400 }
      );
    }

    const tokenHash = hashVerificationToken(token);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc(
      "validate_password_reset_token",
      { p_token_hash: tokenHash }
    );

    if (error) {
      console.error("[reset-password GET] RPC error:", error.message);
      return NextResponse.json(
        {
          ok: false,
          status: "error",
          message: error.message.includes("validate_password_reset_token")
            ? "Jalankan migrasi 0018_password_reset_tokens.sql di Supabase SQL Editor terlebih dahulu."
            : "Tidak dapat memvalidasi tautan reset saat ini.",
        },
        { status: 500 }
      );
    }

    const result = (data ?? {}) as { status?: string; email?: string };
    return NextResponse.json({
      ok: result.status === "valid",
      status: result.status ?? "invalid",
      email: result.email ?? null,
    });
  } catch (err) {
    console.error("[reset-password GET] unexpected:", err);
    return NextResponse.json(
      { ok: false, status: "error", message: "Terjadi kesalahan server." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const json = await request.json().catch(() => ({}));
    const parsed = postSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          status: "invalid_input",
          message:
            parsed.error.issues[0]?.message ||
            "Data reset kata sandi tidak valid.",
        },
        { status: 400 }
      );
    }

    const tokenHash = hashVerificationToken(parsed.data.token);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("consume_password_reset_token", {
      p_token_hash: tokenHash,
      p_new_password: parsed.data.password,
    });

    if (error) {
      console.error("[reset-password POST] RPC error:", error.message);
      return NextResponse.json(
        {
          ok: false,
          status: "error",
          message: error.message.includes("consume_password_reset_token")
            ? "Jalankan migrasi 0018_password_reset_tokens.sql di Supabase SQL Editor terlebih dahulu."
            : "Gagal memperbarui kata sandi. Silakan coba lagi.",
        },
        { status: 500 }
      );
    }

    const result = (data ?? {}) as { status?: string; email?: string };

    if (result.status === "reset_ok") {
      // Pastikan sesi lokal (jika ada) dibersihkan agar user login segar dengan sandi baru
      await supabase.auth.signOut().catch(() => {});
      return NextResponse.json({
        ok: true,
        status: "reset_ok",
        email: result.email ?? null,
        message: "Kata sandi berhasil diperbarui.",
      });
    }

    if (result.status === "expired") {
      return NextResponse.json(
        {
          ok: false,
          status: "expired",
          message:
            "Tautan reset kata sandi sudah kedaluwarsa. Silakan minta tautan baru.",
        },
        { status: 410 }
      );
    }

    if (result.status === "used") {
      return NextResponse.json(
        {
          ok: false,
          status: "used",
          message:
            "Tautan reset kata sandi ini sudah pernah digunakan. Silakan minta tautan baru jika masih diperlukan.",
        },
        { status: 410 }
      );
    }

    return NextResponse.json(
      {
        ok: false,
        status: result.status ?? "invalid",
        message: "Tautan reset kata sandi tidak valid.",
      },
      { status: 400 }
    );
  } catch (err) {
    console.error("[reset-password POST] unexpected:", err);
    return NextResponse.json(
      { ok: false, status: "error", message: "Terjadi kesalahan server." },
      { status: 500 }
    );
  }
}
