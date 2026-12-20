import type { ActiveTenantContext } from "@/types/database";

export type SubscriptionBadgeVariant =
  | "emerald"
  | "teal"
  | "amber"
  | "orange"
  | "rose"
  | "slate"
  | "navy";

export interface SubscriptionLabelInfo {
  planName: string;
  /** Label singkat untuk sidebar / header mobile */
  shortLabel: string;
  /** Label lengkap untuk halaman Pengaturan */
  fullLabel: string;
  variant: SubscriptionBadgeVariant;
  /** Tampilkan peringatan perpanjangan di banner atas */
  needsAttention: boolean;
  /** Keterangan sisa masa aktif yang mudah dibaca */
  statusText: string;
}

export function getSubscriptionLabelInfo(
  context: Pick<
    ActiveTenantContext,
    "subscription" | "subscriptionUsable" | "subscriptionDaysLeft" | "isGracePeriod"
  >
): SubscriptionLabelInfo {
  const sub = context.subscription;
  const planName = sub?.plans?.name?.trim() || "Starter";
  const daysLeft = context.subscriptionDaysLeft;

  if (!sub) {
    return {
      planName: "Belum Ada",
      shortLabel: "Nonaktif",
      fullLabel: "Belum Aktif",
      variant: "rose",
      needsAttention: true,
      statusText: "Belum ada paket langganan aktif.",
    };
  }

  if (!context.subscriptionUsable) {
    const isCanceled = sub.status === "canceled";
    return {
      planName,
      shortLabel: isCanceled ? "Dibatalkan" : `${planName} · Berakhir`,
      fullLabel: isCanceled ? "Dibatalkan" : "Masa Aktif Berakhir",
      variant: "rose",
      needsAttention: true,
      statusText: isCanceled
        ? `Langganan paket ${planName} telah dibatalkan.`
        : `Masa aktif paket ${planName} sudah berakhir.`,
    };
  }

  if (context.isGracePeriod) {
    const suffix = daysLeft !== null ? ` · ${daysLeft}h` : "";
    return {
      planName,
      shortLabel: `Tenggang${suffix}`,
      fullLabel: `Masa Tenggang${daysLeft !== null ? ` (${daysLeft} hari lagi)` : ""}`,
      variant: "amber",
      needsAttention: true,
      statusText:
        daysLeft !== null
          ? `Dalam masa tenggang (${daysLeft} hari tersisa). Segera perpanjang paket ${planName}.`
          : `Dalam masa tenggang. Segera perpanjang paket ${planName}.`,
    };
  }

  if (sub.status === "trialing") {
    const suffix = daysLeft !== null ? ` · ${daysLeft}h` : "";
    const low = daysLeft !== null && daysLeft <= 3;
    return {
      planName,
      shortLabel: `Trial${suffix}`,
      fullLabel:
        daysLeft !== null ? `Trial · Tersisa ${daysLeft} hari` : "Masa Trial",
      variant: low ? "amber" : "orange",
      needsAttention: low,
      statusText:
        daysLeft !== null
          ? `Masa trial paket ${planName} tersisa ${daysLeft} hari.`
          : `Sedang mencoba masa trial paket ${planName}.`,
    };
  }

  // Active paid subscription
  const expiringSoon = daysLeft !== null && daysLeft <= 7;
  const shortLabel =
    daysLeft !== null ? `${planName} · ${daysLeft}h` : `${planName} · Aktif`;
  const fullLabel =
    daysLeft !== null
      ? `Aktif · Tersisa ${daysLeft} hari`
      : `Aktif (${planName})`;

  return {
    planName,
    shortLabel,
    fullLabel,
    variant: expiringSoon ? "amber" : "emerald",
    needsAttention: expiringSoon,
    statusText:
      daysLeft !== null
        ? `Paket ${planName} aktif (${daysLeft} hari lagi).`
        : `Paket ${planName} aktif.`,
  };
}
