import React from "react";
import { cn } from "@/lib/utils";
import type { StockStatus } from "@/types/database";
import { getStockStatusLabel } from "@/lib/format";

type BadgeVariant = "emerald" | "amber" | "rose" | "slate" | "teal" | "navy" | "orange";

const variantClasses: Record<BadgeVariant, string> = {
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
  amber: "bg-accent-50 text-accent-700 ring-accent-200/80",
  orange: "bg-accent-50 text-accent-700 ring-accent-200/80",
  rose: "bg-rose-50 text-rose-700 ring-rose-200/80",
  slate: "bg-slate-100 text-slate-600 ring-slate-200/80",
  teal: "bg-navy-50 text-navy-700 ring-navy-200/80",
  navy: "bg-navy-50 text-navy-700 ring-navy-200/80",
};

export function Badge({
  children,
  variant = "slate",
  className,
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset",
        variantClasses[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

export function StockStatusBadge({ status }: { status: StockStatus }) {
  const variant: BadgeVariant =
    status === "aman"
      ? "navy"
      : status === "menipis"
      ? "orange"
      : status === "habis"
      ? "rose"
      : "slate";

  const dotColor =
    status === "aman"
      ? "bg-navy-600"
      : status === "menipis"
      ? "bg-accent-500"
      : status === "habis"
      ? "bg-rose-500"
      : "bg-slate-400";

  return (
    <Badge variant={variant}>
      <span className={cn("h-1.5 w-1.5 rounded-full", dotColor)} />
      {getStockStatusLabel(status)}
    </Badge>
  );
}
