export type UserRole = string;

export interface User {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: UserRole;
  is_active?: number;
  permissions?: string[];
  plumber?: {
    id: number;
    plumber_code: string;
    referral_code: string;
    membership_level: MembershipLevel;
    account_status: PlumberAccountStatus;
  };
}

export interface PermissionMeta {
  key: string;
  label: string;
  group: string;
  description: string;
}

export interface RoleDefinition {
  id: number;
  name: string;
  description: string;
  permissions: string[];
  is_system: number;
  user_count?: number;
}

export interface CompanySettings {
  id: number;
  company_name: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  tax_number: string;
  currency_symbol: string;
  invoice_prefix: string;
  next_invoice_number: number;
  quotation_prefix: string;
  next_quotation_number: number;
  invoice_footer_note: string;
  quotation_footer_note: string;
  allow_operator_price_override: number;
  gemini_api_key?: string;
}

export interface BrandProductLine {
  id: number;
  brand_id: number;
  brand_name?: string;
  brand_code?: string;
  name: string;
  description?: string;
  is_active: number;
  product_count?: number;
  price_list_count?: number;
  latest_price_list_name?: string | null;
  latest_effective_date?: string | null;
  latest_price_list_id?: number | null;
}

export interface Brand {
  id: number;
  name: string;
  code: string;
  description: string;
  contact_info: string;
  default_discount_pct: number;
  is_active: number;
  product_count?: number;
  product_line_count?: number;
  price_list_count?: number;
  latest_price_list_name?: string;
  latest_price_list_id?: number;
}

export interface Category {
  id: number;
  name: string;
  parent_type: 'Sanitary' | 'Electrical' | 'General';
  description: string;
}

export interface UniversalProduct {
  id: number;
  upc: string;
  name: string;
  category_id: number | null;
  category_name?: string;
  category_type?: string;
  size: string;
  angle_or_spec: string;
  material: string;
  unit: string;
  description: string;
  brands?: Record<number, {
    available: boolean;
    brand_product_id?: number;
    brand_product_name?: string;
    brand_sku?: string;
    price_list_name?: string;
    list_price?: number | null;
    discount_pct?: number;
    net_price?: number | null;
  }>;
}

export interface BrandProduct {
  id: number;
  brand_id: number;
  brand_name?: string;
  brand_code?: string;
  product_line_id?: number | null;
  product_line_name?: string | null;
  default_discount_pct?: number;
  universal_product_id: number | null;
  upc?: string;
  universal_name?: string;
  brand_product_name: string;
  brand_sku: string;
  category_id: number | null;
  category_name?: string;
  size: string;
  specification: string;
  unit: string;
  is_active: number;
  list_price?: number | null;
  price_list_id?: number | null;
}

export interface PriceList {
  id: number;
  brand_id: number;
  brand_name: string;
  brand_code: string;
  product_line_id?: number | null;
  product_line_name?: string | null;
  name: string;
  effective_date: string;
  import_date: string;
  source_filename: string;
  default_discount_pct_snapshot: number;
  notes: string;
  item_count?: number;
  imported_by_name?: string;
}

export interface Customer {
  id: number;
  name: string;
  company_name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  tax_id: string;
  opening_balance: number;
  notes: string;
  invoice_count?: number;
  quotation_count?: number;
  outstanding_balance?: number;
}

export interface ShopItem {
  id: number;
  sku: string;
  name: string;
  category_id: number | null;
  category_name?: string;
  size: string;
  specification: string;
  unit: string;
  cost_price: number;
  selling_price: number;
  default_discount_pct: number;
  is_active: number;
}

export interface LineItemDraft {
  key: string;
  brand_product_id: number | null;
  universal_product_id: number | null;
  price_list_id?: number | null;
  is_shop_item?: boolean;
  shop_item_id?: number | null;
  upc?: string | null;
  product_name: string;
  brand_name?: string;
  unit: string;
  quantity: number;
  list_price: number;
  discount_pct: number;
  discounted_unit_price: number;
  line_total: number;
  is_manual_price?: boolean;
  is_custom_discount?: boolean;
  manual_unit_price?: number;
}

export interface Quotation {
  id: number;
  quotation_number: string;
  customer_id: number;
  customer_name: string;
  customer_company?: string;
  brand_id: number;
  brand_name: string;
  price_list_id: number;
  price_list_name: string;
  status: 'Draft' | 'Sent' | 'Approved' | 'Converted' | 'Cancelled';
  applied_discount_pct: number;
  subtotal_list_amount: number;
  total_discount_amount: number;
  grand_total: number;
  notes: string;
  valid_until: string;
  created_at: string;
  item_count?: number;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  quotation_id: number | null;
  customer_id: number;
  customer_name: string;
  customer_company?: string;
  brand_id: number;
  brand_name: string;
  price_list_id: number;
  price_list_name: string;
  applied_discount_pct: number;
  grand_total: number;
  paid_amount: number;
  payment_status: 'Unpaid' | 'Partial' | 'Paid';
  invoice_date: string;
  due_date: string;
  notes: string;
  item_count?: number;
  plumber_id?: number | null;
  plumber_code?: string | null;
  plumber_name?: string | null;
  referral_code?: string | null;
}

export type MembershipLevel = 'Bronze' | 'Silver' | 'Gold' | 'Platinum';
export type PlumberAccountStatus = 'Active' | 'Inactive' | 'Suspended';
export type PartnerType = 'Plumber' | 'Electrician';

export interface PlumberLookup {
  id: number;
  plumber_code: string;
  referral_code: string;
  full_name: string;
  partner_type?: PartnerType;
  mobile_number: string;
  membership_level: MembershipLevel;
  account_status: PlumberAccountStatus;
}

export interface RecruitSummary {
  id: number;
  plumber_code: string;
  referral_code: string;
  full_name: string;
  partner_type: PartnerType;
  mobile_number?: string;
  registration_date: string;
  account_status: PlumberAccountStatus;
  membership_level?: MembershipLevel;
  lifetime_referred_sales?: number;
  threshold_sales?: number;
  remaining_to_threshold?: number;
  progress_pct?: number;
  bonus_points: number;
  bonus_credited: boolean;
  bonus_credited_at: string | null;
}

export interface PlumberSummary {
  id: number;
  user_id?: number | null;
  username?: string;
  plumber_code: string;
  referral_code: string;
  partner_type?: PartnerType;
  full_name: string;
  mobile_number: string;
  address: string;
  profile_picture: string;
  registration_date: string;
  membership_level: MembershipLevel;
  account_status: PlumberAccountStatus;
  lifetime_referred_sales: number;
  carry_forward_sales: number;
  total_earned_points: number;
  redeemed_points: number;
  available_points: number;
  tier_qualification_sales?: number;
  recruit_bonus_points_earned?: number;
  referred_customers_count: number;
  pending_redemptions?: number;
  referred_by_plumber_id?: number | null;
  referred_by_name?: string | null;
  referred_by_code?: string | null;
  referral_bonus_points?: number;
  referral_bonus_threshold?: number;
  referral_bonus_credited?: number;
  referral_bonus_credited_at?: string | null;
  recruits_count?: number;
  recruits_unlocked_count?: number;
  notes?: string;
}

export interface MembershipTierInfo {
  level: MembershipLevel;
  label: string;
  minSales: number;
  maxSales: number | null;
  ratePer100?: number;
  nextLevel: MembershipLevel | null;
  nextThreshold: number | null;
  benefits: string[];
  lifetimeSales: number;
  grossLifetimeSales?: number;
  remainingToNext: number;
  progressPct: number;
}

export interface ReferredSale {
  id: number;
  invoice_id?: number | null;
  invoice_number: string;
  invoice_date: string;
  customer_id?: number | null;
  customer_name: string;
  customer_mobile: string;
  is_genuine_referral: number;
  plumber_id: number;
  plumber_code_snapshot: string;
  referral_code_snapshot: string;
  plumber_name?: string;
  membership_level?: MembershipLevel;
  total_invoice_amount: number;
  eligible_sales_amount: number;
  returned_amount?: number;
  payment_status: 'Unpaid' | 'Partial' | 'Paid';
  transaction_status: 'Pending' | 'Verified' | 'Cancelled' | 'Returned';
  points_earned: number;
  points_credited: number;
  notes: string;
  verified_by_name?: string;
}

export interface RewardMilestone {
  id: number;
  title: string;
  required_points: number;
  shopping_credit: number;
  description: string;
  sort_order: number;
  state?: 'Locked' | 'Unlocked' | 'Pending' | 'Redeemed';
  points_needed?: number;
  progress_pct?: number;
  can_request_now?: boolean;
}

export interface RewardRedemption {
  id: number;
  plumber_id: number;
  milestone_id: number;
  milestone_title?: string;
  plumber_code?: string;
  plumber_name?: string;
  mobile_number?: string;
  membership_level?: MembershipLevel;
  available_points?: number;
  required_points: number;
  reward_value: number;
  status: 'Pending' | 'Approved' | 'Rejected';
  plumber_notes: string;
  admin_notes: string;
  requested_at: string;
  reviewed_by_name?: string;
  reviewed_at?: string;
}

export interface PointsLedgerEntry {
  id: number;
  plumber_id: number;
  entry_type: 'EARN' | 'REVERSAL' | 'REDEEM' | 'ADJUSTMENT' | 'RECRUIT_BONUS';
  points: number;
  eligible_amount: number;
  description: string;
  created_at: string;
}

export interface SupplierAccount {
  id: number;
  brand_id: number | null;
  code: string;
  name: string;
  default_fixed_discount_pct: number;
  eligible_categories_label: string;
  non_eligible_categories_label: string;
  opening_balance: number;
  notes: string;
  is_active: number;
  invoice_count?: number;
  total_net_invoices?: number;
  total_payments?: number;
}

export type SupplierReconciliationStatus = 'Matched' | 'Not Matched' | 'Pending Verification' | 'Disputed';

export interface SupplierInvoice {
  id: number;
  supplier_id: number;
  invoice_date: string;
  invoice_number: string;
  gross_amount: number;
  fixed_discount_pct: number;
  fixed_discount_amount: number;
  net_amount: number;
  upvc_pprc_amount: number;
  upvc_pprc_discount_pct: number;
  upvc_pprc_discount_amount: number;
  water_tanks_amount: number;
  water_tanks_discount_pct: number;
  water_tanks_discount_amount: number;
  other_items_amount: number;
  other_items_discount_pct: number;
  other_items_discount_amount: number;
  other_items_subtype: string;
  delivery_method: 'Company Delivered' | 'Self Pickup' | 'Site Delivery';
  delivery_date: string;
  delivery_charges: number;
  delivery_notes: string;
  issue_status: string;
  ledger_matched: number;
  reconciliation_status: SupplierReconciliationStatus;
  reconciliation_notes: string;
  notes: string;
}

export interface SupplierPayment {
  id: number;
  supplier_id: number;
  payment_date: string;
  amount: number;
  payment_method: 'Bank Transfer' | 'Cash';
  reference_number: string;
  notes: string;
  ledger_deducted: number;
  verification_status: 'Verified' | 'Pending Verification';
  reconciliation_status: SupplierReconciliationStatus;
  reconciliation_notes: string;
}

export interface SupplierIncentive {
  id: number;
  supplier_id: number;
  incentive_date: string;
  period_type: 'Month' | 'Quarter' | 'Year';
  period_label: string;
  period_start: string;
  period_end: string;
  eligible_sales_snapshot: number;
  amount: number;
  reference_number: string;
  status: 'Received' | 'Pending' | 'Adjusted in Account';
  linked_invoice_id: number | null;
  linked_invoice_number?: string | null;
  reconciliation_matched: number;
  reconciliation_notes: string;
  notes: string;
}

export interface SupplierAdjustment {
  id: number;
  supplier_id: number;
  adjustment_date: string;
  adjustment_type: 'Credit' | 'Debit';
  amount: number;
  reference_number: string;
  description: string;
  incentive_id: number | null;
  reconciliation_status: SupplierReconciliationStatus;
  notes: string;
}

