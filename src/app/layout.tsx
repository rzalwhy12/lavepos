import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { PwaInstallPrompt } from "@/components/pwa/PwaInstallPrompt";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LavePOS — Kasir Simpel, Stok Rapi, Nota WhatsApp",
  description:
    "Aplikasi kasir (POS) multi-tenant modern untuk UMKM Indonesia. Checkout 3 ketukan, stok otomatis, pajak sederhana, laporan laba bersih, dan kirim nota langsung lewat WhatsApp.",
  applicationName: "LavePOS",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "LavePOS",
  },
  icons: {
    icon: "/lavepos-icon.png",
    apple: "/lavepos-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0B1730",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={plusJakartaSans.variable}>
      <body className="font-sans antialiased bg-canvas text-slate-900 min-h-screen">
        <ToastProvider>
          {children}
          <PwaInstallPrompt />
        </ToastProvider>
      </body>
    </html>
  );
}
