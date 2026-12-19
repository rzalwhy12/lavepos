// Minimal Service Worker untuk mendukung instalasi PWA LavePOS
// Tidak melakukan caching agresif pada API/auth agar data kasir & stok selalu real-time.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Pass-through ke jaringan agar transaksi POS, stok, dan sesi Supabase selalu segar
});
