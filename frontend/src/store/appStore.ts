import { useSyncExternalStore } from 'react';
import { CompanySettings, LineItemDraft, User } from '../types';

export interface BillingDraft {
  customerId?: string;
  walkinMode?: boolean;
  walkinName?: string;
  walkinPhone?: string;
  saveAsCustomer?: boolean;
  brandId?: string;
  productLineId?: string;
  priceListId?: string;
  discountPct?: number;
  discountSource?: string;
  addDiscount?: string;
  paidAmount?: string;
  paymentMethod?: string;
  invoiceDate?: string;
  notes?: string;
  cart?: LineItemDraft[];
}

export interface QuotationDraft {
  editorOpen?: boolean;
  editingId?: number | null;
  customerId?: string;
  walkinMode?: boolean;
  walkinName?: string;
  walkinPhone?: string;
  saveAsCustomer?: boolean;
  brandId?: string;
  productLineId?: string;
  priceListId?: string;
  discountPct?: number;
  discountSource?: string;
  addDiscount?: string;
  qStatus?: 'Draft' | 'Sent' | 'Approved' | 'Cancelled';
  validUntil?: string;
  notes?: string;
  cart?: LineItemDraft[];
}

export const DEFAULT_COMPANY: CompanySettings = {
  id: 1,
  company_name: 'ALHRSH Billing & Quotation System',
  tagline: 'Sanitary & Electrical Solutions',
  address: '',
  phone: '',
  email: '',
  tax_number: '',
  currency_symbol: 'Rs.',
  invoice_prefix: 'INV',
  next_invoice_number: 1001,
  quotation_prefix: 'QTN',
  next_quotation_number: 1001,
  invoice_footer_note: '',
  quotation_footer_note: '',
  allow_operator_price_override: 0,
};

interface AppStoreState {
  user: User | null;
  checkingAuth: boolean;
  company: CompanySettings;
  billingDrafts: Record<number, BillingDraft>;
  quotationDrafts: Record<number, QuotationDraft>;
}

let state: AppStoreState = {
  user: null,
  checkingAuth: true,
  company: DEFAULT_COMPANY,
  billingDrafts: {},
  quotationDrafts: {},
};

const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export const appStore = {
  getState(): AppStoreState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  setUser(user: User | null) {
    state = { ...state, user };
    emit();
  },

  setCheckingAuth(checkingAuth: boolean) {
    state = { ...state, checkingAuth };
    emit();
  },

  setCompany(company: CompanySettings) {
    state = { ...state, company };
    emit();
  },

  getBillingDraft(userId: number): BillingDraft | null {
    return state.billingDrafts[userId] || null;
  },

  setBillingDraft(userId: number, draft: BillingDraft) {
    state = {
      ...state,
      billingDrafts: { ...state.billingDrafts, [userId]: draft },
    };
    emit();
  },

  clearBillingDraft(userId: number) {
    if (!(userId in state.billingDrafts)) return;
    const next = { ...state.billingDrafts };
    delete next[userId];
    state = { ...state, billingDrafts: next };
    emit();
  },

  getQuotationDraft(userId: number): QuotationDraft | null {
    return state.quotationDrafts[userId] || null;
  },

  setQuotationDraft(userId: number, draft: QuotationDraft) {
    state = {
      ...state,
      quotationDrafts: { ...state.quotationDrafts, [userId]: draft },
    };
    emit();
  },

  clearQuotationDraft(userId: number) {
    if (!(userId in state.quotationDrafts)) return;
    const next = { ...state.quotationDrafts };
    delete next[userId];
    state = { ...state, quotationDrafts: next };
    emit();
  },

  resetAll() {
    state = {
      user: null,
      checkingAuth: false,
      company: DEFAULT_COMPANY,
      billingDrafts: {},
      quotationDrafts: {},
    };
    emit();
  },
};

export function useAppStore(): AppStoreState {
  return useSyncExternalStore(appStore.subscribe, appStore.getState, appStore.getState);
}
