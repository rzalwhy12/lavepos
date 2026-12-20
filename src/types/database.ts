export type TaxMode = "exclusive" | "inclusive";
export type MemberRole = "owner" | "admin" | "cashier";
export type SubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "expired";
export type PaymentMethod = "cash" | "qris" | "transfer" | "debit";
export type DiscountType = "amount" | "percent";
export type StockMovementType = "in" | "out_sale" | "adjust" | "void_restore";
export type StockStatus = "aman" | "menipis" | "habis" | "non_stok";
export type HppMode = "manual" | "recipe";
export type HppUnit = "gr" | "kg" | "ml" | "liter" | "pcs";
export type BaseUnit = "g" | "ml" | "pcs";
export type PurchaseUnit = "kg" | "g" | "liter" | "ml" | "pcs";

export interface Ingredient {
  id: string;
  tenant_id: string;
  name: string;
  base_unit: BaseUnit;
  stock_qty: number;
  unit_cost: number;
  low_stock_threshold: number;
  created_at: string;
  updated_at: string;
}

export interface IngredientMovement {
  id: string;
  tenant_id: string;
  ingredient_id: string;
  type: "in" | "out" | "adjust";
  purchase_qty: number | null;
  purchase_unit: string | null;
  total_price: number | null;
  qty_delta: number;
  qty_before: number;
  qty_after: number;
  unit_cost_before: number;
  unit_cost_after: number;
  reason: string | null;
  created_at: string;
  ingredients?: { id: string; name: string; base_unit: BaseUnit } | null;
}

export interface ProductRecipe {
  id: string;
  tenant_id: string;
  product_id: string;
  ingredient_id: string;
  qty_used: number;
  ingredients?: { id: string; name: string; base_unit: BaseUnit; unit_cost: number } | null;
}

export interface HppIngredient {
  id: string;
  stock_product_id?: string | null;
  name: string;
  purchase_price: number;
  pack_qty: number;
  pack_unit: HppUnit;
  usage_qty: number;
  usage_unit: HppUnit;
}

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  price_monthly: number;
  max_products: number | null;
  max_members: number | null;
  features: string[];
  is_active: boolean;
  sort_order: number;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  logo_url: string | null;
  onboarding_completed?: boolean;
  receipt_footer: string;
  tax_enabled: boolean;
  tax_name: string;
  tax_rate: number;
  tax_mode: TaxMode;
  payment_bank_name?: string | null;
  payment_account_number?: string | null;
  payment_account_holder?: string | null;
  payment_qris_url?: string | null;
  storefront_enabled?: boolean;
  created_at: string;
  updated_at: string;
}

export interface TenantMember {
  id: string;
  tenant_id: string;
  user_id: string;
  display_name: string;
  role: MemberRole;
  is_active: boolean;
  created_at: string;
}

export interface TenantInvitation {
  id: string;
  tenant_id: string;
  email: string;
  display_name: string | null;
  role: "admin" | "cashier";
  token: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  created_at: string;
}

export interface Subscription {
  id: string;
  tenant_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  trial_ends_at: string | null;
  current_period_start: string;
  current_period_end: string | null;
  grace_until: string | null;
  canceled_at: string | null;
  plans?: Plan | null;
}

export interface Category {
  id: string;
  tenant_id: string;
  name: string;
  color: string;
  sort_order: number;
}

export interface Product {
  id: string;
  tenant_id: string;
  category_id: string | null;
  sku: string | null;
  barcode?: string | null;
  name: string;
  price: number;
  cost_price: number;
  stock_qty: number;
  stock_unit?: HppUnit;
  low_stock_threshold: number;
  track_stock: boolean;
  is_active: boolean;
  color_tag: string;
  image_url: string | null;
  hpp_mode?: HppMode;
  hpp_ingredients?: HppIngredient[];
  created_at: string;
  updated_at: string;
  categories?: { id: string; name: string; color: string } | null;
}

export interface Customer {
  id: string;
  tenant_id: string;
  name: string;
  phone_raw: string | null;
  phone_normalized: string | null;
  email: string | null;
  tags: string[];
  notes: string | null;
  total_orders: number;
  total_spent: number;
  last_visit_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Shift {
  id: string;
  tenant_id: string;
  opened_by: string;
  closed_by: string | null;
  status: "open" | "closed";
  opening_cash: number;
  closing_cash: number | null;
  expected_cash: number | null;
  cash_sales_total: number;
  notes: string | null;
  opened_at: string;
  closed_at: string | null;
}

export interface TransactionRecord {
  id: string;
  tenant_id: string;
  shift_id: string | null;
  customer_id: string | null;
  customer_name_snapshot: string | null;
  customer_phone_snapshot: string | null;
  invoice_number: string;
  receipt_token: string;
  status: "paid" | "void";
  payment_method: PaymentMethod;
  subtotal: number;
  discount_type: DiscountType | null;
  discount_value: number;
  discount_amount: number;
  tax_enabled_snapshot: boolean;
  tax_name_snapshot: string;
  tax_rate_snapshot: number;
  tax_mode_snapshot: TaxMode;
  tax_amount: number;
  total_amount: number;
  total_cogs: number;
  cash_received: number;
  change_amount: number;
  notes: string | null;
  created_by: string;
  cashier_name_snapshot: string;
  created_at: string;
}

export interface TransactionItemRecord {
  id: string;
  tenant_id: string;
  transaction_id: string;
  product_id: string | null;
  product_name_snapshot: string;
  product_sku_snapshot: string | null;
  qty: number;
  unit_price_snapshot: number;
  unit_cost_snapshot: number;
  line_total: number;
  line_cogs: number;
}

export interface StockMovement {
  id: string;
  tenant_id: string;
  product_id: string;
  type: StockMovementType;
  qty_delta: number;
  qty_before: number;
  qty_after: number;
  unit_cost: number | null;
  reference_type: string | null;
  reference_id: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: string;
  products?: { id: string; name: string; sku: string | null } | null;
}

export interface Expense {
  id: string;
  tenant_id: string;
  category: string;
  title: string;
  amount: number;
  expense_date: string;
  payment_method: PaymentMethod;
  notes: string | null;
  created_by: string;
  created_at: string;
}

export interface ReceiptItemPayload {
  product_id?: string;
  name: string;
  sku: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface PosCheckoutResult {
  id: string;
  invoice_number: string;
  receipt_token: string;
  created_at: string;
  payment_method: PaymentMethod;
  subtotal: number;
  discount_type: DiscountType | null;
  discount_value: number;
  discount_amount: number;
  tax_enabled: boolean;
  tax_name: string;
  tax_rate: number;
  tax_mode: TaxMode;
  tax_amount: number;
  total_amount: number;
  cash_received: number;
  change_amount: number;
  customer_name: string | null;
  customer_phone: string | null;
  cashier_name: string;
  items: ReceiptItemPayload[];
}

export interface PublicReceipt {
  invoice_number: string;
  receipt_token: string;
  status: "paid" | "void";
  created_at: string;
  payment_method: PaymentMethod;
  subtotal: number;
  discount_type: DiscountType | null;
  discount_value: number;
  discount_amount: number;
  tax_enabled: boolean;
  tax_name: string;
  tax_rate: number;
  tax_mode: TaxMode;
  tax_amount: number;
  total_amount: number;
  cash_received: number;
  change_amount: number;
  customer_name: string | null;
  customer_phone: string | null;
  cashier_name: string;
  notes: string | null;
  business: {
    name: string;
    phone: string | null;
    address: string | null;
    logo_url?: string | null;
    receipt_footer: string;
  };
  items: ReceiptItemPayload[];
}

export interface ActiveTenantContext {
  userId: string;
  userEmail: string;
  member: TenantMember;
  tenant: Tenant;
  subscription: Subscription | null;
  subscriptionUsable: boolean;
  subscriptionDaysLeft: number | null;
  isGracePeriod: boolean;
}

export type SubscriptionPaymentStatus = "pending" | "approved" | "rejected";

export interface PlatformBillingSettings {
  id: number;
  bank_name: string;
  account_number: string;
  account_holder: string;
  instructions: string;
  qris_image_url: string | null;
  support_whatsapp: string;
  updated_at: string;
}

export interface SubscriptionPayment {
  id: string;
  tenant_id: string;
  plan_id: string;
  duration_months: 1 | 3 | 6 | 12;
  amount: number;
  sender_name: string;
  sender_bank: string | null;
  proof_path: string;
  notes: string | null;
  status: SubscriptionPaymentStatus;
  submitted_by: string | null;
  submitted_email: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
  plans?: { id?: string; name: string; code: string } | null;
}

export type OnlineOrderType = "pickup" | "dine_in" | "delivery";
export type OnlineOrderStatus = "pending" | "completed" | "canceled";

export interface OnlineOrderItem {
  product_id: string;
  name: string;
  sku: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface OnlineOrder {
  id: string;
  tenant_id: string;
  order_code: string;
  customer_name: string;
  customer_phone: string;
  order_type: OnlineOrderType;
  payment_method: "cash" | "qris" | "transfer";
  notes: string | null;
  delivery_address?: string | null;
  delivery_maps_url?: string | null;
  payment_proof_url?: string | null;
  items: OnlineOrderItem[];
  subtotal: number;
  tax_enabled_snapshot: boolean;
  tax_name_snapshot: string;
  tax_rate_snapshot: number;
  tax_mode_snapshot: TaxMode;
  tax_amount: number;
  total_amount: number;
  status: OnlineOrderStatus;
  transaction_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicStorefrontProduct {
  id: string;
  category_id: string | null;
  sku: string | null;
  barcode?: string | null;
  name: string;
  price: number;
  stock_qty: number;
  low_stock_threshold: number;
  track_stock: boolean;
  color_tag: string;
  image_url: string | null;
}

export interface PublicStorefrontData {
  tenant: {
    id: string;
    name: string;
    slug: string;
    phone: string | null;
    address: string | null;
    logo_url: string | null;
    receipt_footer: string;
    tax_enabled: boolean;
    tax_name: string;
    tax_rate: number;
    tax_mode: TaxMode;
    payment_bank_name: string | null;
    payment_account_number: string | null;
    payment_account_holder: string | null;
    payment_qris_url: string | null;
  };
  accepting_orders: boolean;
  categories: Array<{
    id: string;
    name: string;
    color: string;
  }>;
  products: PublicStorefrontProduct[];
}
