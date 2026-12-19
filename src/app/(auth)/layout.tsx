import React, { Suspense } from "react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-slate-500">
          Memuat halaman...
        </div>
      }
    >
      {children}
    </Suspense>
  );
}
