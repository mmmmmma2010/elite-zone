export type UserRole = "owner" | "manager" | "cashier";
export type Lang = "ar" | "en";

export interface User {
  id: string;
  tenant_id: string;
  name: string;
  username: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface TenantInfo {
  id: string;
  name: string;
  currency: string;
  rounding_minutes: number;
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

export interface SessionDetail {
  id: string;
  device_id: string;
  device_name: string;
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
  grand_total: string;
  discount_reason: string | null;
  payment_method: string | null;
  segments: SessionSegment[];
  orders: SessionOrder[];
}

export interface DeviceFloor {
  id: string;
  name: string;
  device_type: "PS5" | "PS4" | "VIP" | "PC" | "BILLIARDS";
  rate_single: string;
  rate_multi: string;
  rate_match: string;
  status: "available" | "occupied" | "maintenance";
  qr_token: string;
  sort_order: number;
  active_session: SessionDetail | null;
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
  is_active: boolean;
  recipe_ingredients: RecipeIngredient[];
}

export interface InventoryItem {
  id: string;
  name_ar: string;
  name_en: string;
  unit: "pcs" | "g" | "ml";
  current_qty: string;
  min_threshold: string;
  unit_cost: string;
  is_low_stock: boolean;
  updated_at: string;
}

export interface Order {
  id: string;
  shift_id: string;
  session_id: string | null;
  idempotency_key: string;
  order_type: "session" | "takeaway";
  source?: "staff" | "qr";
  customer_note?: string | null;
  payment_method: string | null;
  status: "confirmed" | "voided";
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
  credit_sales: string;
  debt_repayments_cash: string;
  debt_repayments_non_cash: string;
  expenses_total: string;
  expected_cash: string;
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

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  balance: string;
  notes: string | null;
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

export interface ReportsSummary {
  gaming_revenue: string;
  cafeteria_revenue: string;
  discounts_total: string;
  net_revenue: string;
  cafeteria_cogs: string;
  expenses_total: string;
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
