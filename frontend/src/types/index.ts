export type UserRole = "super_admin" | "owner" | "admin" | "manager" | "cashier" | "staff" | "custom";
export type Lang = "ar" | "en";
export type ThemeMode = "dark" | "light";

export const ALL_PERMISSIONS = [
  "dashboard_sessions",
  "cafeteria",
  "shift_management",
  "apply_discounts",
  "finance",
  "inventory",
  "reports",
  "devices_rates",
  "staff",
  "system_settings",
] as const;

export type StaffPermission = (typeof ALL_PERMISSIONS)[number];

export interface User {
  id: string;
  tenant_id: string;
  name: string;
  username: string;
  email?: string | null;
  role: UserRole;
  permissions: string[];
  is_active: boolean;
  created_at: string;
}

export interface TenantInfo {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  timezone: string;
  rounding_minutes: number;
  round_to_nearest_5: boolean;
  discount_enabled: boolean;
  service_enabled: boolean;
  service_type: "PERCENTAGE" | "FIXED";
  service_value: string;
  print_enabled: boolean;
  paper_size: "58MM" | "80MM" | "A4";
  auto_print: boolean;
  receipt_header?: string | null;
  receipt_footer?: string | null;
}

export interface TenantSettingsFull {
  id: string;
  tenantId: string;
  cafeName: string;
  currency: string;
  currencySymbol: string;
  timezone: string;
  roundingMinutes: number;
  roundToNearest5: boolean;
  discountEnabled: boolean;
  serviceEnabled: boolean;
  serviceType: "PERCENTAGE" | "FIXED";
  serviceValue: string;
  printEnabled: boolean;
  paperSize: "58MM" | "80MM" | "A4";
  printerName: string | null;
  copies: number;
  autoPrint: boolean;
  receiptHeader: string | null;
  receiptFooter: string | null;
  updatedAt: string;
}

export interface ShiftBrief {
  id: string;
  opened_at: string;
  opening_float: string;
  status: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
  tenant: TenantInfo;
  active_shift: ShiftBrief | null;
  impersonating?: boolean;
}

export interface DeviceType {
  id: string;
  tenant_id: string | null;
  name: string;
  icon: string;
  color: string;
  is_system: boolean;
}

export interface DevicePriceHistory {
  id: string;
  device_id: string;
  single_rate: string;
  multi_rate: string;
  changed_by_id: string;
  created_at: string;
}

export interface SessionSegment {
  id: string;
  device_id: string;
  device_name: string | null;
  mode: "single" | "multi" | "match";
  rate_applied: string;
  match_count: number;
  started_at: string;
  ended_at: string | null;
  subtotal: string;
}

export interface SessionOrderItem {
  id: string;
  menu_item_id: string;
  item_name_snapshot: string;
  qty: number;
  unit_price: string;
  line_total: string;
}

export interface SessionOrder {
  id: string;
  status: string;
  source?: "staff" | "qr";
  customer_note?: string | null;
  total_amount: string;
  created_at: string;
  items: SessionOrderItem[];
}

export interface InvoicePayment {
  method: string;
  amount: string;
}

export interface SessionDetail {
  id: string;
  device_id: string;
  device_name: string;
  transferred_from_device_id?: string | null;
  shift_id: string;
  customer_id: string | null;
  billing_mode: "open" | "timed" | "match";
  planned_minutes: number | null;
  started_at: string;
  paused_at: string | null;
  ended_at: string | null;
  status: "active" | "paused" | "closed";
  current_mode: "single" | "multi" | "match";
  gaming_total: string;
  orders_total: string;
  discount_amount: string;
  service_charge: string;
  rounding_adjustment: string;
  grand_total: string;
  discount_reason: string | null;
  payment_method: string | null;
  invoice_number?: string | null;
  payments: InvoicePayment[];
  reward_redeemed: Array<{ reward_rule_id: string; name: string; reward_type: string }>;
  segments: SessionSegment[];
  orders: SessionOrder[];
}

export interface DeviceFloor {
  id: string;
  name: string;
  device_type: string;
  device_type_id?: string | null;
  rate_single: string;
  rate_multi: string;
  rate_match: string;
  supports_matches: boolean;
  status: "available" | "occupied" | "maintenance" | "offline";
  qr_token: string;
  sort_order: number;
  active_promotion_name?: string | null;
  active_session: SessionDetail | null;
}

export interface Promotion {
  id: string;
  tenant_id: string;
  name: string;
  promo_type: "PERCENTAGE" | "FIXED_HOURLY_PRICE";
  value: string;
  target_scope: "ALL_HOURLY" | "DEVICE_TYPE" | "DEVICE";
  target_id: string | null;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
}

export interface RewardRule {
  id: string;
  tenant_id: string;
  name: string;
  reward_type: "FREE_TIME" | "FREE_DRINK";
  threshold_minutes: number;
  free_minutes: number | null;
  product_id: string | null;
  is_active: boolean;
}

export interface MenuCategory {
  id: string;
  name_ar: string;
  name_en: string;
  sort_order: number;
}

export interface RecipeIngredient {
  inventory_item_id: string;
  name_ar: string;
  name_en: string;
  unit: string;
  qty_required: string;
  unit_cost: string;
}

export interface MenuItem {
  id: string;
  category_id: string;
  name_ar: string;
  name_en: string;
  price: string;
  unit_cogs: string;
  profit_margin: string;
  made_to_order: boolean;
  stock_qty: number;
  min_stock_threshold: number;
  stock_status: "IN_STOCK" | "LOW" | "OUT_OF_STOCK";
  image_url?: string | null;
  is_active: boolean;
  recipe_ingredients: RecipeIngredient[];
}

export interface InventoryItem {
  id: string;
  name_ar: string;
  name_en: string;
  unit: "pcs" | "g" | "ml" | "kg" | "l";
  current_qty: string;
  min_threshold: string;
  unit_cost: string;
  is_active: boolean;
  is_low_stock: boolean;
  updated_at: string;
}

export interface StockMovement {
  id: string;
  inventory_item_id: string | null;
  menu_item_id: string | null;
  item_name: string;
  movement_type: string;
  qty_delta: string;
  unit_cost: string;
  reference_id: string | null;
  reason: string | null;
  created_at: string;
}

export interface Order {
  id: string;
  shift_id: string;
  session_id: string | null;
  device_name?: string | null;
  idempotency_key: string;
  order_type: "session" | "takeaway";
  source?: "staff" | "qr";
  customer_note?: string | null;
  payment_method: string | null;
  invoice_number?: string | null;
  status: "pending" | "confirmed" | "voided" | "rejected";
  total_amount: string;
  total_cogs: string;
  void_reason: string | null;
  created_at: string;
  items: {
    id: string;
    menu_item_id: string;
    item_name_snapshot: string;
    qty: number;
    unit_price: string;
    unit_cogs: string;
    line_total: string;
  }[];
  low_stock_alerts: Array<{
    inventory_item_id: string;
    name_ar: string;
    name_en: string;
    current_qty: string;
    min_threshold: string;
    unit: string;
  }>;
}

export interface ShiftCashBreakdown {
  opening_float: string;
  cash_sales: string;
  wallet_sales: string;
  card_sales: string;
  instapay_sales: string;
  non_cash_total: string;
  credit_sales: string;
  credit_consumed: string;
  credit_topups?: string;
  debt_created?: string;
  debt_settled?: string;
  gaming_total: string;
  cafeteria_total: string;
  other_income: string;
  debt_repayments_cash: string;
  debt_repayments_non_cash: string;
  expenses_total: string;
  expected_cash: string;
  session_count: number;
}

export interface Shift {
  id: string;
  cashier_id: string;
  cashier_name: string;
  opened_at: string;
  closed_at: string | null;
  opening_float: string;
  expected_cash: string | null;
  actual_cash: string | null;
  variance: string | null;
  status: "open" | "closed";
  notes: string | null;
  cash_breakdown: ShiftCashBreakdown | null;
}

export interface Expense {
  id: string;
  shift_id: string;
  category: string;
  amount: string;
  description: string;
  created_by: string;
  created_at: string;
}

export interface FinanceTransaction {
  id: string;
  shift_id: string | null;
  employee_id: string;
  employee_name: string;
  tx_type: "INCOME" | "EXPENSE";
  category: string;
  amount: string;
  description: string;
  created_at: string;
}

export interface FinanceBalance {
  total_income: string;
  total_expenses: string;
  treasury_balance: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  balance: string;
  notes: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface CustomerTransaction {
  id: string;
  customer_id: string;
  shift_id: string;
  session_id: string | null;
  tx_type: string;
  payment_method: string;
  amount: string;
  notes: string | null;
  created_at: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  shift_id: string;
  cashier_id: string;
  cashier_name: string;
  invoice_type: string;
  session_id: string | null;
  order_id: string | null;
  device_id: string | null;
  customer_id: string | null;
  subtotal_before_discount: string;
  discount_type: string;
  discount_value: string;
  discount_amount: string;
  total_after_discount: string;
  service_charge: string;
  rounding_adjustment: string;
  total: string;
  status: "OPEN" | "COMPLETED" | "CANCELLED";
  cancel_reason: string | null;
  created_at: string;
  payments: InvoicePayment[];
}

export interface ReportsSummary {
  gaming_revenue: string;
  cafeteria_revenue: string;
  discounts_total: string;
  net_revenue: string;
  cafeteria_cogs: string;
  expenses_total: string;
  other_income: string;
  net_profit: string;
  sessions_count: number;
  orders_count: number;
  low_stock_count: number;
  payment_split: Record<string, string>;
}

export interface DeviceUtilization {
  device_id: string;
  device_name: string;
  device_type: string;
  sessions_count: number;
  total_minutes: number;
  gaming_revenue: string;
}

export interface AuditLog {
  id: string;
  actor_id: string;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string | null;
  payload_json: string;
  created_at: string;
}

export interface PublicMenuItem {
  id: string;
  category_id: string;
  name_ar: string;
  name_en: string;
  price: string;
  made_to_order?: boolean;
  stock_status?: string;
}

export interface PublicQrContext {
  cafe_name: string;
  currency: string;
  device_id: string;
  device_name: string;
  device_type: string;
  has_active_session: boolean;
  session_status: string | null;
  started_at: string | null;
  gaming_total: string;
  orders_total: string;
  grand_total: string;
  categories: MenuCategory[];
  items: PublicMenuItem[];
  session_orders: SessionOrder[];
}

export interface Plan {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  price: string;
  list_price: string | null;
  interval: string;
  interval_count: number;
  features_en: string[];
  features_ar: string[];
  badge_en: string | null;
  badge_ar: string | null;
  is_featured: boolean;
  is_public: boolean;
  archived_at: string | null;
}

export interface Subscription {
  id: string;
  tenant_id: string;
  tenant_name: string;
  plan_id: string | null;
  plan_name: string | null;
  status: string;
  starts_at: string;
  ends_at: string | null;
  days_remaining: number | null;
  price_at_activation: string;
}

export interface SubscriptionRequest {
  id: string;
  tenant_id: string;
  tenant_name: string;
  plan_id: string;
  plan_name: string;
  price_at_request: string;
  status: string;
  proof_reference: string | null;
  payment_proof_url: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface OfflineTerminal {
  id: string;
  terminal_id: string;
  tenant_id: string;
  name: string;
  is_primary: boolean;
  last_sync_at: string | null;
  created_at: string;
}

export interface InvoiceLineItem {
  label: string;
  qty: string;
  unit_price: string;
  total: string;
}

export interface InvoiceDetail extends Invoice {
  device_name?: string | null;
  device_type?: string | null;
  customer_name?: string | null;
  session_minutes?: number | null;
  started_at?: string | null;
  ended_at?: string | null;
  line_items: InvoiceLineItem[];
}

export interface ProductProfitabilityRow {
  menu_item_id: string;
  name_ar: string;
  name_en: string;
  qty_sold: number;
  revenue: string;
  cogs: string;
  net_profit: string;
  margin_pct: string;
}

export interface PurchaseNeedRow {
  inventory_item_id: string;
  name_ar: string;
  name_en: string;
  unit: string;
  consumed_qty: string;
  current_qty: string;
  min_threshold: string;
  suggested_reorder_qty: string;
  unit_cost: string;
  estimated_cost: string;
}
