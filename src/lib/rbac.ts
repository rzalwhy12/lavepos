import type { MemberRole } from "@/types/database";

export type PlatformAdminRole = "superadmin" | "support";

export interface TenantPermissions {
  canUsePos: boolean;
  canManageCustomers: boolean;
  canDeleteCustomers: boolean;
  canManageProducts: boolean;
  canManageStock: boolean;
  canManageExpenses: boolean;
  canViewReports: boolean;
  canViewProfitAndCogs: boolean;
  canManageSettings: boolean;
  canManageTeam: boolean;
  canManageSubscription: boolean;
}

const ROLE_PERMISSIONS: Record<MemberRole, TenantPermissions> = {
  owner: {
    canUsePos: true,
    canManageCustomers: true,
    canDeleteCustomers: true,
    canManageProducts: true,
    canManageStock: true,
    canManageExpenses: true,
    canViewReports: true,
    canViewProfitAndCogs: true,
    canManageSettings: true,
    canManageTeam: true,
    canManageSubscription: true,
  },
  admin: {
    canUsePos: true,
    canManageCustomers: true,
    canDeleteCustomers: true,
    canManageProducts: true,
    canManageStock: true,
    canManageExpenses: true,
    canViewReports: true,
    canViewProfitAndCogs: true,
    canManageSettings: false,
    canManageTeam: false,
    canManageSubscription: false,
  },
  cashier: {
    canUsePos: true,
    canManageCustomers: true,
    canDeleteCustomers: false,
    canManageProducts: false,
    canManageStock: false,
    canManageExpenses: false,
    canViewReports: false,
    canViewProfitAndCogs: false,
    canManageSettings: false,
    canManageTeam: false,
    canManageSubscription: false,
  },
};

export function getTenantPermissions(role: MemberRole): TenantPermissions {
  return ROLE_PERMISSIONS[role];
}

export function canAccessTenantRoute(
  role: MemberRole,
  pathname: string
): boolean {
  const perms = getTenantPermissions(role);

  if (pathname === "/pos" || pathname.startsWith("/pos/")) {
    return perms.canUsePos;
  }
  if (pathname === "/customers" || pathname.startsWith("/customers/")) {
    return perms.canManageCustomers;
  }
  if (pathname === "/products" || pathname.startsWith("/products/")) {
    return perms.canManageProducts;
  }
  if (pathname === "/stock" || pathname.startsWith("/stock/")) {
    return perms.canManageStock;
  }
  if (pathname === "/expenses" || pathname.startsWith("/expenses/")) {
    return perms.canManageExpenses;
  }
  if (pathname === "/reports" || pathname.startsWith("/reports/")) {
    return perms.canViewReports;
  }
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return perms.canManageSettings;
  }
  return true;
}

export function getTenantRoleLabel(role: MemberRole): string {
  switch (role) {
    case "owner":
      return "Pemilik";
    case "admin":
      return "Admin";
    case "cashier":
      return "Kasir";
  }
}

export function getPlatformRoleLabel(role: PlatformAdminRole): string {
  return role === "superadmin" ? "Super Admin" : "Support";
}
