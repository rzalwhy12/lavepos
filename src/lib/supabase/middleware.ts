import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "@/lib/supabase/env";

type CookieToSet = { name: string; value: string; options: CookieOptions };

const PROTECTED_PREFIXES = [
  "/onboarding",
  "/pos",
  "/products",
  "/stock",
  "/customers",
  "/expenses",
  "/reports",
  "/settings",
  "/admin",
];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const { url: supabaseUrl, key: supabaseAnonKey } = getSupabaseEnv();

  // Jangan crash bila env belum diisi saat setup awal
  if (!supabaseUrl || !supabaseAnonKey) {
    return supabaseResponse;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const searchParams = request.nextUrl.searchParams;
  const isAdminLogin = pathname === "/admin/login";
  const isAdminRoute =
    !isAdminLogin && (pathname === "/admin" || pathname.startsWith("/admin/"));
  const isProtected =
    !isAdminLogin &&
    PROTECTED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
  const isLoginPage = pathname === "/login";
  const isRegisterPage = pathname === "/register";
  const isOnboarding = isRegisterPage && searchParams.get("step") === "onboarding";

  if (!user && isAdminRoute) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/admin/login";
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }

  if (!user && isProtected) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    redirectUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(redirectUrl);
  }

  // Izinkan user yang sudah login tetap mengakses /register?step=onboarding
  // (untuk menyelesaikan pembuatan usaha setelah verifikasi email atau jika belum punya tenant).
  if (user && (isLoginPage || (isRegisterPage && !isOnboarding))) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/pos";
    redirectUrl.search = "";
    return NextResponse.redirect(redirectUrl);
  }

  return supabaseResponse;
}
