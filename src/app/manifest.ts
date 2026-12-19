import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LavePOS — Sistem Kasir & Usaha",
    short_name: "LavePOS",
    description:
      "Aplikasi kasir (POS) multi-tenant modern untuk UMKM Indonesia. Checkout cepat, stok otomatis, pajak sederhana, dan nota WhatsApp.",
    start_url: "/pos",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#F4F6FA",
    theme_color: "#0B1730",
    categories: ["business", "finance", "productivity"],
    icons: [
      {
        src: "/lavepos-icon.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/lavepos-icon.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
