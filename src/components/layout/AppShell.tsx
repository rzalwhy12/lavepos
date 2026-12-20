"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Download,
  Headset,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingCart,
  Store,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { ActiveTenantContext } from "@/types/database";
import { buildSupportWhatsAppUrl, SUPPORT_WA_DISPLAY } from "@/lib/constants";
import { triggerPwaInstallModal } from "@/components/pwa/PwaInstallPrompt";
import { OfflineStatusBar } from "@/components/offline/OfflineStatusBar";
import { clearAllOfflineCatalogs } from "@/lib/offline/db";
import { getSubscriptionLabelInfo } from "@/lib/subscription";
import { cn } from "@/lib/utils";
import { canAccessTenantRoute } from "@/lib/rbac";
import { Badge } from "@/components/ui/Badge";

const NAV_ITEMS = [
  { href: "/pos", label: "Kasir", icon: ShoppingCart },
  { href: "/products", label: "Produk", icon: Package },
  { href: "/stock", label: "Stok", icon: Boxes },
  { href: "/customers", label: "Pelanggan", icon: Users },
  { href: "/expenses", label: "Pengeluaran", icon: Wallet },
  { href: "/reports", label: "Laporan", icon: BarChart3 },
  { href: "/settings", label: "Pengaturan", icon: Settings },
];

const MOBILE_TABS = [
  { href: "/pos", label: "Kasir", icon: ShoppingCart },
  { href: "/stock", label: "Stok", icon: Boxes },
  { href: "/customers", label: "Pelanggan", icon: Users },
  { href: "/reports", label: "Laporan", icon: BarChart3 },
];

const ROLE_LABELS = {
  owner: "Pemilik",
  admin: "Admin",
  cashier: "Kasir",
};

export function AppShell({
  context,
  children,
}: {
  context: ActiveTenantContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [isStandalonePwa, setIsStandalonePwa] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;
    setIsStandalonePwa(standalone);
  }, []);

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    canAccessTenantRoute(context.member.role, item.href)
  );
  const visibleMobileTabs = MOBILE_TABS.filter((tab) =>
    canAccessTenantRoute(context.member.role, tab.href)
  );

  const supportWaUrl = buildSupportWhatsAppUrl(
    `Halo Technical Support LavePOS, saya dari usaha "${context.tenant.name}" (${context.tenant.slug} · ${context.userEmail}) membutuhkan bantuan.`
  );

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await clearAllOfflineCatalogs();
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const subInfo = getSubscriptionLabelInfo(context);

  const subscriptionBadge = (dark = false) => {
    if (dark && subInfo.variant === "orange") {
      return (
        <span className="inline-flex items-center rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[11px] font-bold text-accent-300 ring-1 ring-inset ring-accent-400/30">
          {subInfo.shortLabel}
        </span>
      );
    }
    if (dark && subInfo.variant === "emerald") {
      return (
        <span className="inline-flex items-center rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
          {subInfo.shortLabel}
        </span>
      );
    }
    if (dark && subInfo.variant === "amber") {
      return (
        <span className="inline-flex items-center rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-300 ring-1 ring-inset ring-amber-400/30">
          {subInfo.shortLabel}
        </span>
      );
    }
    return <Badge variant={subInfo.variant}>{subInfo.shortLabel}</Badge>;
  };

  const showSubBanner = subInfo.needsAttention;

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Desktop Sidebar — Biru Dongker Elegan */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:bg-navy-900 lg:text-white lg:shadow-xl">
        <div className="flex flex-col gap-2 border-b border-white/10 px-4 py-4">
          <div className="flex items-center justify-center rounded-xl bg-white px-3 py-1.5 shadow-sm">
            <img
              src="/lavepos-logo-wide.png"
              alt="LavePOS"
              className="h-8 w-auto object-contain"
            />
          </div>
          <div className="flex items-center justify-center gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
            {context.tenant.logo_url && (
              <img
                src={context.tenant.logo_url}
                alt={context.tenant.name}
                className="h-5 w-5 shrink-0 rounded-md bg-white object-contain p-0.5"
              />
            )}
            <p className="truncate text-[11px] font-semibold text-navy-100">
              {context.tenant.name}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-5">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition",
                  active
                    ? "bg-white/10 text-white shadow-sm ring-1 ring-inset ring-white/10"
                    : "text-navy-200 hover:bg-white/5 hover:text-white"
                )}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-accent-500" />
                )}
                <Icon
                  className={cn(
                    "h-5 w-5 shrink-0 transition",
                    active
                      ? "text-accent-400"
                      : "text-navy-300 group-hover:text-white"
                  )}
                />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="rounded-2xl border border-white/10 bg-navy-800/90 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-navy-300">
                Langganan
              </span>
              {subscriptionBadge(true)}
            </div>
            <p className="mt-2.5 truncate text-sm font-bold text-white">
              {context.member.display_name}
            </p>
            <p className="truncate text-xs text-navy-300">
              {ROLE_LABELS[context.member.role]} · {context.userEmail}
            </p>
            <div className="mt-3">
              <OfflineStatusBar
                tenantId={context.tenant.id}
                tenantName={context.tenant.name}
              />
            </div>
            <a
              href={supportWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Technical Support WA: ${SUPPORT_WA_DISPLAY}`}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500 hover:border-emerald-500 hover:text-white"
            >
              <Headset className="h-3.5 w-3.5" />
              Support WA · {SUPPORT_WA_DISPLAY}
            </a>
            {!isStandalonePwa && (
              <button
                type="button"
                onClick={triggerPwaInstallModal}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-accent-400/30 bg-accent-500/15 px-3 py-2 text-xs font-semibold text-accent-300 transition hover:bg-accent-500 hover:border-accent-500 hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Install Aplikasi
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-navy-100 transition hover:bg-accent-500 hover:border-accent-500 hover:text-white disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              {signingOut ? "Keluar..." : "Keluar"}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer — Biru Dongker Elegan */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-navy-950/60 backdrop-blur-[2px] lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="flex h-full w-72 max-w-[82vw] flex-col bg-navy-900 text-white shadow-float">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-sm">
                  <img
                    src="/lavepos-icon.png"
                    alt="LavePOS"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-white">
                    Lave<span className="text-accent-400">POS</span>
                  </p>
                  <p className="truncate text-xs text-navy-200">
                    {context.tenant.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-xl p-1.5 text-navy-200 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 space-y-1 px-3 py-4">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold transition",
                      active
                        ? "bg-white/10 text-white ring-1 ring-inset ring-white/10"
                        : "text-navy-200 hover:bg-white/5 hover:text-white"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-5 w-5",
                        active ? "text-accent-400" : "text-navy-300"
                      )}
                    />
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-white/10 p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-medium text-navy-200">
                  {context.member.display_name} ({ROLE_LABELS[context.member.role]})
                </span>
                {subscriptionBadge(true)}
              </div>
              <a
                href={supportWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500 hover:text-white"
              >
                <Headset className="h-4 w-4" />
                Technical Support ({SUPPORT_WA_DISPLAY})
              </a>
              {!isStandalonePwa && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    triggerPwaInstallModal();
                  }}
                  className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl border border-accent-400/30 bg-accent-500/15 px-3 py-2 text-xs font-semibold text-accent-300 hover:bg-accent-500 hover:text-white"
                >
                  <Download className="h-4 w-4" />
                  Install Aplikasi (PWA)
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                disabled={signingOut}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white hover:bg-accent-500 hover:border-accent-500"
              >
                <LogOut className="h-4 w-4" />
                {signingOut ? "Keluar..." : "Keluar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-navy-800 bg-navy-900 px-3 text-white lg:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu"
              className="rounded-xl p-2 text-navy-100 hover:bg-white/10"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">
                {context.tenant.name}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <OfflineStatusBar
              tenantId={context.tenant.id}
              tenantName={context.tenant.name}
              compact
            />
            {subscriptionBadge(true)}
          </div>
        </header>

        {/* Subscription Warning Banner */}
        {showSubBanner && (
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-xs sm:px-6 sm:text-sm",
              !context.subscriptionUsable
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-accent-200 bg-accent-50 text-accent-900"
            )}
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-accent-600" />
              {!context.subscriptionUsable ? (
                <span>
                  {subInfo.statusText} Checkout kasir dikunci sementara hingga
                  diperpanjang.
                </span>
              ) : (
                <span>
                  {subInfo.statusText} Perpanjang atau ubah paket kapan saja di
                  Pengaturan.
                </span>
              )}
            </div>
            <Link
              href="/settings"
              className="rounded-lg bg-navy-900 px-3 py-1 text-xs font-bold text-white shadow-sm hover:bg-navy-800"
            >
              Kelola Langganan
            </Link>
          </div>
        )}

        <main className="flex-1 pb-20 lg:pb-0">{children}</main>

        {/* Mobile Bottom Navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-slate-200 bg-white/95 px-2 backdrop-blur lg:hidden">
          {visibleMobileTabs.map((tab) => {
            const Icon = tab.icon;
            const active =
              pathname === tab.href || pathname.startsWith(`${tab.href}/`);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-bold transition",
                  active ? "text-accent-600" : "text-navy-400"
                )}
              >
                <Icon className="h-5 w-5" />
                {tab.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-bold text-navy-400"
          >
            <Menu className="h-5 w-5" />
            Lainnya
          </button>
        </nav>
      </div>
    </div>
  );
}
