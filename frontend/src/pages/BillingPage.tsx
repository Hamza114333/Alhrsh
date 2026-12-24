import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Receipt,
  Search,
  Plus,
  Trash2,
  Printer,
  Download,
  CheckCircle2,
  CreditCard,
  ShieldAlert,
  Camera,
  RotateCcw,
  Award,
} from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { hasPermission } from '../permissions';
import { exportInvoicePdf, printInvoiceHtml } from '../pdfExport';
import { appStore, BillingDraft } from '../store/appStore';
import PaperSlipScannerModal from '../components/PaperSlipScannerModal';
import { Brand, BrandProduct, BrandProductLine, CompanySettings, Customer, Invoice, LineItemDraft, PlumberLookup, PriceList, ShopItem, User } from '../types';

interface Props {
  user: User;
  company: CompanySettings;
  autoOpenScanner?: boolean;
  onScannerAutoOpened?: () => void;
  pendingSlipImport?: { brandId: number; items: LineItemDraft[] } | null;
  onSlipImportConsumed?: () => void;
  onSendSlipToQuotation?: (brandId: number, items: LineItemDraft[]) => void;
}

export default function BillingPage({
  user,
  company,
  autoOpenScanner,
  onScannerAutoOpened,
  pendingSlipImport,
  onSlipImportConsumed,
  onSendSlipToQuotation,
}: Props) {
  const sym = company.currency_symbol || 'Rs.';
  const initialDraft = useMemo(() => appStore.getBillingDraft(user.id), [user.id]);

  const [tab, setTab] = useState<'new' | 'history'>('new');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [productLines, setProductLines] = useState<BrandProductLine[]>([]);
  const [priceLists, setPriceLists] = useState<PriceList[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<BrandProduct[]>([]);
  const [shopItems, setShopItems] = useState<ShopItem[]>([]);
  const [pickerMode, setPickerMode] = useState<'brand' | 'shop'>('brand');
  const [invoices, setInvoices] = useState<Invoice[]>([]);

  // Billing form state (restored from unsaved draft if present)
  const [customerId, setCustomerId] = useState(() => initialDraft?.customerId || '');
  const [walkinMode, setWalkinMode] = useState(() => Boolean(initialDraft?.walkinMode));
  const [walkinName, setWalkinName] = useState(() => initialDraft?.walkinName || '');
  const [walkinPhone, setWalkinPhone] = useState(() => initialDraft?.walkinPhone || '');
  const [saveAsCustomer, setSaveAsCustomer] = useState(() => Boolean(initialDraft?.saveAsCustomer));
  const [brandId, setBrandId] = useState(() => initialDraft?.brandId || '');
  const [productLineId, setProductLineId] = useState(() => initialDraft?.productLineId || '');
  const [priceListId, setPriceListId] = useState(() => initialDraft?.priceListId || '');
  const [discountPct, setDiscountPct] = useState(() => (typeof initialDraft?.discountPct === 'number' ? initialDraft.discountPct : 0));
  const [discountSource, setDiscountSource] = useState(() => initialDraft?.discountSource || '');
  const [addQty, setAddQty] = useState('1');
  const [addDiscount, setAddDiscount] = useState(() =>
    initialDraft?.addDiscount !== undefined
      ? String(initialDraft.addDiscount)
      : typeof initialDraft?.discountPct === 'number'
        ? String(initialDraft.discountPct)
        : '0'
  );
  const [productQuery, setProductQuery] = useState('');
  const [stagedBrandProduct, setStagedBrandProduct] = useState<BrandProduct | null>(null);
  const [stagedShopItem, setStagedShopItem] = useState<ShopItem | null>(null);
  const [cart, setCart] = useState<LineItemDraft[]>(() => (Array.isArray(initialDraft?.cart) ? initialDraft.cart : []));
  const [paidAmount, setPaidAmount] = useState(() => initialDraft?.paidAmount || '0');
  const [paymentMethod, setPaymentMethod] = useState(() => initialDraft?.paymentMethod || 'Cash');
  const [invoiceDate, setInvoiceDate] = useState(() => initialDraft?.invoiceDate || new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(() => initialDraft?.notes || '');

  const qtyInputRef = useRef<HTMLInputElement>(null);
  const restoredDiscountPairRef = useRef<string | null>(
    initialDraft && (initialDraft.cart?.length || initialDraft.discountSource === 'manual_override')
      ? `${initialDraft.customerId || ''}::${initialDraft.brandId || ''}`
      : null
  );
  const restoredPriceListRef = useRef<string | null>(initialDraft?.priceListId || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  // Print preview modal (strict customer format: NO discounts shown)
  const [printData, setPrintData] = useState<{ invoice: any; items: any[]; company: CompanySettings } | null>(null);
  const [historySearch, setHistorySearch] = useState('');

  // Payment modal for existing invoice
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');

  // Optional Plumber Referral Attribution
  const [activePlumbers, setActivePlumbers] = useState<PlumberLookup[]>([]);
  const [plumberId, setPlumberId] = useState('');
  const [referralCodeInput, setReferralCodeInput] = useState('');
  const [isGenuineReferral, setIsGenuineReferral] = useState(false);
  const [eligibleSalesAmount, setEligibleSalesAmount] = useState('');
  const [verifyReferralNow, setVerifyReferralNow] = useState(false);

  const canOverridePrice = hasPermission(user, 'override_prices') || company.allow_operator_price_override === 1;
  const canVerifyReferral = hasPermission(user, 'manage_loyalty');

  async function loadInitial() {
    const [cRes, bRes, invRes, sRes, pRes] = await Promise.all([
      apiFetch<{ customers: Customer[] }>('/api/customers'),
      apiFetch<{ brands: Brand[] }>('/api/catalog/brands'),
      apiFetch<{ invoices: Invoice[] }>('/api/billing/invoices'),
      apiFetch<{ shop_items: ShopItem[] }>('/api/catalog/shop-items'),
      apiFetch<{ plumbers: PlumberLookup[] }>('/api/loyalty/plumbers/lookup').catch(() => ({ plumbers: [] })),
    ]);
    setCustomers(cRes.customers);
    setBrands(bRes.brands);
    setInvoices(invRes.invoices);
    setShopItems(sRes.shop_items);
    setActivePlumbers(pRes.plumbers || []);

    if (!customerId && cRes.customers.length > 0) setCustomerId(String(cRes.customers[0].id));
    if (!brandId && bRes.brands.length > 0) setBrandId(String(bRes.brands[0].id));
  }

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiFetch<{ customers: Customer[] }>('/api/customers', { signal: controller.signal }),
      apiFetch<{ brands: Brand[] }>('/api/catalog/brands', { signal: controller.signal }),
      apiFetch<{ invoices: Invoice[] }>('/api/billing/invoices', { signal: controller.signal }),
      apiFetch<{ shop_items: ShopItem[] }>('/api/catalog/shop-items', { signal: controller.signal }),
      apiFetch<{ plumbers: PlumberLookup[] }>('/api/loyalty/plumbers/lookup', { signal: controller.signal }).catch(() => ({ plumbers: [] })),
    ])
      .then(([cRes, bRes, invRes, sRes, pRes]) => {
        if (controller.signal.aborted) return;
        setCustomers(cRes.customers);
        setBrands(bRes.brands);
        setInvoices(invRes.invoices);
        setShopItems(sRes.shop_items);
        setActivePlumbers(pRes.plumbers || []);
        if (!customerId && cRes.customers.length > 0) setCustomerId(String(cRes.customers[0].id));
        if (!brandId && bRes.brands.length > 0) setBrandId(String(bRes.brands[0].id));
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (autoOpenScanner) {
      setTab('new');
      setScannerOpen(true);
      onScannerAutoOpened?.();
    }
  }, [autoOpenScanner]);

  useEffect(() => {
    if (pendingSlipImport && pendingSlipImport.items.length > 0) {
      restoredDiscountPairRef.current = null;
      restoredPriceListRef.current = null;
      setTab('new');
      setBrandId(String(pendingSlipImport.brandId));
      setProductLineId('');
      setPriceListId('__all_latest__');
      setCart(pendingSlipImport.items);
      setStagedBrandProduct(null);
      setStagedShopItem(null);
      setSuccessMsg(`Loaded ${pendingSlipImport.items.length} scanned item(s) into Bill / Invoice.`);
      onSlipImportConsumed?.();
    }
  }, [pendingSlipImport]);

  // Persist unsaved billing draft across menu navigation in Pinia-style in-memory store
  useEffect(() => {
    const hasWork =
      cart.length > 0 ||
      Boolean(walkinName.trim()) ||
      Boolean(walkinPhone.trim()) ||
      Boolean(notes.trim()) ||
      (Number(paidAmount) || 0) > 0 ||
      discountSource === 'manual_override';
    if (!hasWork) {
      appStore.clearBillingDraft(user.id);
      return;
    }
    const payload: BillingDraft = {
      customerId,
      walkinMode,
      walkinName,
      walkinPhone,
      saveAsCustomer,
      brandId,
      productLineId,
      priceListId,
      discountPct,
      discountSource,
      addDiscount,
      paidAmount,
      paymentMethod,
      invoiceDate,
      notes,
      cart,
    };
    appStore.setBillingDraft(user.id, payload);
  }, [
    user.id,
    customerId,
    walkinMode,
    walkinName,
    walkinPhone,
    saveAsCustomer,
    brandId,
    productLineId,
    priceListId,
    discountPct,
    discountSource,
    addDiscount,
    paidAmount,
    paymentMethod,
    invoiceDate,
    notes,
    cart,
  ]);

  // Load product lines & price lists when brand changes
  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    Promise.all([
      apiFetch<{ product_lines: BrandProductLine[] }>(`/api/catalog/product-lines?brand_id=${brandId}`),
      apiFetch<{ price_lists: PriceList[] }>(`/api/pricelists?brand_id=${brandId}`),
    ])
      .then(([linesRes, plRes]) => {
        if (cancelled) return;
        setProductLines(linesRes.product_lines);
        setPriceLists(plRes.price_lists);
        const restored = restoredPriceListRef.current;
        restoredPriceListRef.current = null;
        if (
          restored &&
          (restored === '__all_latest__' || plRes.price_lists.some((pl) => String(pl.id) === restored))
        ) {
          setPriceListId(restored);
        } else {
          setPriceListId(plRes.price_lists.length > 0 ? '__all_latest__' : '');
        }
      })
      .catch((err: any) => setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [brandId]);

  const visiblePriceLists = useMemo(() => {
    if (!productLineId) return priceLists;
    return priceLists.filter((pl) => String(pl.product_line_id || '') === productLineId);
  }, [priceLists, productLineId]);

  useEffect(() => {
    if (!productLineId) {
      if (priceLists.length > 0 && !priceListId) {
        setPriceListId('__all_latest__');
      }
      return;
    }
    if (visiblePriceLists.length > 0) {
      if (!visiblePriceLists.some((pl) => String(pl.id) === priceListId)) {
        setPriceListId(String(visiblePriceLists[0].id));
      }
    } else {
      setPriceListId('');
    }
  }, [visiblePriceLists, productLineId, priceLists.length]);

  // Load effective discount when customer or brand changes
  useEffect(() => {
    if (!brandId) return;
    const pairKey = `${customerId || ''}::${brandId}`;
    if (restoredDiscountPairRef.current === pairKey) {
      restoredDiscountPairRef.current = null;
      return;
    }
    restoredDiscountPairRef.current = null;
    const controller = new AbortController();
    apiFetch<{ discount_pct: number; source: string }>(
      `/api/billing/effective-discount?brand_id=${brandId}&customer_id=${customerId || ''}`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        setDiscountPct(res.discount_pct);
        setAddDiscount(String(res.discount_pct));
        setDiscountSource(res.source);
        // Recalculate non-manual, non-custom-discount items in cart when customer/brand discount changes
        setCart((prev) =>
          prev.map((item) => {
            if (item.is_shop_item || item.is_manual_price || item.is_custom_discount) return item;
            const unitDisc = Math.round(item.list_price * (1 - res.discount_pct / 100) * 100) / 100;
            return {
              ...item,
              discount_pct: res.discount_pct,
              discounted_unit_price: unitDisc,
              line_total: Math.round(unitDisc * item.quantity * 100) / 100,
            };
          })
        );
      })
      .catch((err: any) => {
        if (err?.name !== 'AbortError') setError(err.message);
      });
    return () => controller.abort();
  }, [customerId, brandId]);

  // Load brand products with prices for selected price list (or latest per product line when '__all_latest__')
  useEffect(() => {
    if (!brandId || !priceListId) {
      setCatalogProducts([]);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ brand_id: brandId });
    if (priceListId !== '__all_latest__') {
      params.set('price_list_id', priceListId);
    }
    if (productLineId) {
      params.set('product_line_id', productLineId);
    }
    apiFetch<{ products: BrandProduct[] }>(`/api/catalog/products?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setCatalogProducts(res.products);
      })
      .catch((err: any) => {
        if (err?.name !== 'AbortError') setError(err.message);
      });
    return () => controller.abort();
  }, [brandId, priceListId, productLineId]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const sorted = [...catalogProducts].sort((a, b) => {
      const aHas = a.list_price !== null && a.list_price !== undefined ? 1 : 0;
      const bHas = b.list_price !== null && b.list_price !== undefined ? 1 : 0;
      return bHas - aHas;
    });
    if (!q) return sorted.slice(0, 25);
    const tokens = q.split(/\s+/).filter(Boolean);
    return sorted.filter((p) => {
      const nameHay = (p.brand_product_name || '').toLowerCase();
      return tokens.every((tok) => nameHay.includes(tok));
    });
  }, [catalogProducts, productQuery]);

  const filteredShopItems = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return shopItems;
    const tokens = q.split(/\s+/).filter(Boolean);
    return shopItems.filter((s) => {
      const nameHay = (s.name || '').toLowerCase();
      return tokens.every((tok) => nameHay.includes(tok));
    });
  }, [shopItems, productQuery]);

  function applyOverallDiscount(rawVal: number) {
    const nextDisc = Math.min(100, Math.max(0, Number.isNaN(rawVal) ? 0 : rawVal));
    setDiscountPct(nextDisc);
    setDiscountSource('manual_override');
    if (pickerMode === 'brand' && !stagedShopItem) {
      setAddDiscount(String(nextDisc));
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.is_shop_item || item.is_manual_price) return item;
        const unitDisc = Math.round(item.list_price * (1 - nextDisc / 100) * 100) / 100;
        return {
          ...item,
          is_custom_discount: false,
          discount_pct: nextDisc,
          discounted_unit_price: unitDisc,
          line_total: Math.round(unitDisc * item.quantity * 100) / 100,
        };
      })
    );
  }

  function resetOverallDiscount() {
    if (!brandId) return;
    apiFetch<{ discount_pct: number; source: string }>(
      `/api/billing/effective-discount?brand_id=${brandId}&customer_id=${customerId || ''}`
    )
      .then((res) => {
        setDiscountPct(res.discount_pct);
        setDiscountSource(res.source);
        if (pickerMode === 'brand' && !stagedShopItem) {
          setAddDiscount(String(res.discount_pct));
        }
        setCart((prev) =>
          prev.map((item) => {
            if (item.is_shop_item || item.is_manual_price) return item;
            const unitDisc = Math.round(item.list_price * (1 - res.discount_pct / 100) * 100) / 100;
            return {
              ...item,
              is_custom_discount: false,
              discount_pct: res.discount_pct,
              discounted_unit_price: unitDisc,
              line_total: Math.round(unitDisc * item.quantity * 100) / 100,
            };
          })
        );
      })
      .catch((err: any) => setError(err.message));
  }

  function focusQtyInput() {
    setTimeout(() => {
      qtyInputRef.current?.focus();
      qtyInputRef.current?.select();
    }, 0);
  }

  function selectBrandProduct(p: BrandProduct) {
    if (p.list_price === null || p.list_price === undefined) {
      setError(`"${p.brand_product_name}" has no price in the selected price list.`);
      return;
    }
    setError('');
    setStagedShopItem(null);
    setStagedBrandProduct(p);
    setAddQty('1');
    setAddDiscount(String(discountPct));
    focusQtyInput();
  }

  function selectShopItem(s: ShopItem) {
    setError('');
    setStagedBrandProduct(null);
    setStagedShopItem(s);
    setAddQty('1');
    setAddDiscount(String(s.default_discount_pct ?? 0));
    focusQtyInput();
  }

  function clearDraft() {
    setCart([]);
    setPaidAmount('0');
    setNotes('');
    setWalkinName('');
    setWalkinPhone('');
    setSaveAsCustomer(false);
    setWalkinMode(false);
    setStagedBrandProduct(null);
    setStagedShopItem(null);
    setPlumberId('');
    setReferralCodeInput('');
    setIsGenuineReferral(false);
    setEligibleSalesAmount('');
    setVerifyReferralNow(false);
    appStore.clearBillingDraft(user.id);
    resetOverallDiscount();
  }

  function addShopItemToCart(s: ShopItem) {
    const qtyToAdd = Math.max(0.01, Number(addQty) || 1);
    const discToUse = Math.min(100, Math.max(0, addDiscount === '' ? s.default_discount_pct : Number(addDiscount)));
    if (Number.isNaN(discToUse)) {
      setError('Please enter a valid discount percentage (0 - 100).');
      return;
    }
    setError('');
    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (x) => x.is_shop_item && x.shop_item_id === s.id && !x.is_manual_price && x.discount_pct === discToUse
      );
      if (existingIdx >= 0) {
        return prev.map((x, idx) => {
          if (idx !== existingIdx) return x;
          const qty = Math.round((x.quantity + qtyToAdd) * 100) / 100;
          return { ...x, quantity: qty, line_total: Math.round(x.discounted_unit_price * qty * 100) / 100 };
        });
      }
      const listP = Number(s.selling_price);
      const unitDisc = Math.round(listP * (1 - discToUse / 100) * 100) / 100;
      return [
        ...prev,
        {
          key: `shop-${s.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          brand_product_id: null,
          universal_product_id: null,
          is_shop_item: true,
          shop_item_id: s.id,
          product_name: s.name,
          brand_name: 'Shop Item',
          unit: s.unit || 'Pcs',
          quantity: qtyToAdd,
          list_price: listP,
          discount_pct: discToUse,
          discounted_unit_price: unitDisc,
          line_total: Math.round(unitDisc * qtyToAdd * 100) / 100,
          is_custom_discount: true,
        },
      ];
    });
    setAddQty('1');
    setAddDiscount('0');
    setStagedShopItem(null);
  }

  function addProductToCart(p: BrandProduct) {
    if (p.list_price === null || p.list_price === undefined) {
      setError(`"${p.brand_product_name}" has no price in the selected price list.`);
      return;
    }
    const qtyToAdd = Math.max(0.01, Number(addQty) || 1);
    const discToUse = Math.min(100, Math.max(0, addDiscount === '' ? discountPct : Number(addDiscount)));
    if (Number.isNaN(discToUse)) {
      setError('Please enter a valid discount percentage (0 - 100).');
      return;
    }
    setError('');
    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (x) => x.brand_product_id === p.id && !x.is_manual_price && x.discount_pct === discToUse
      );
      if (existingIdx >= 0) {
        return prev.map((x, idx) => {
          if (idx !== existingIdx) return x;
          const qty = Math.round((x.quantity + qtyToAdd) * 100) / 100;
          return { ...x, quantity: qty, line_total: Math.round(x.discounted_unit_price * qty * 100) / 100 };
        });
      }
      const listP = Number(p.list_price);
      const unitDisc = Math.round(listP * (1 - discToUse / 100) * 100) / 100;
      return [
        ...prev,
        {
          key: `${p.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          brand_product_id: p.id,
          universal_product_id: p.universal_product_id,
          price_list_id: p.price_list_id ?? null,
          upc: p.upc,
          product_name: p.brand_product_name,
          brand_name: p.brand_name,
          unit: p.unit || 'Pcs',
          quantity: qtyToAdd,
          list_price: listP,
          discount_pct: discToUse,
          discounted_unit_price: unitDisc,
          line_total: Math.round(unitDisc * qtyToAdd * 100) / 100,
          is_custom_discount: discToUse !== discountPct,
        },
      ];
    });
    setAddQty('1');
    setAddDiscount(String(discountPct));
    setStagedBrandProduct(null);
  }

  function commitStagedItem() {
    if (stagedBrandProduct) {
      addProductToCart(stagedBrandProduct);
      return;
    }
    if (stagedShopItem) {
      addShopItemToCart(stagedShopItem);
    }
  }

  function updateQty(key: string, qty: number) {
    setCart((prev) =>
      prev.map((it) =>
        it.key === key
          ? {
              ...it,
              quantity: Math.max(0.01, qty),
              line_total: Math.round(it.discounted_unit_price * Math.max(0.01, qty) * 100) / 100,
            }
          : it
      )
    );
  }

  function updateItemDiscount(key: string, newDiscRaw: number) {
    const newDisc = Math.min(100, Math.max(0, Number.isNaN(newDiscRaw) ? 0 : newDiscRaw));
    setCart((prev) =>
      prev.map((it) => {
        if (it.key !== key) return it;
        const unitDisc = Math.round(it.list_price * (1 - newDisc / 100) * 100) / 100;
        return {
          ...it,
          is_manual_price: false,
          manual_unit_price: undefined,
          is_custom_discount: newDisc !== discountPct,
          discount_pct: newDisc,
          discounted_unit_price: unitDisc,
          line_total: Math.round(unitDisc * it.quantity * 100) / 100,
        };
      })
    );
  }

  function updateManualUnitPrice(key: string, newPrice: number) {
    if (!canOverridePrice) return;
    setCart((prev) =>
      prev.map((it) =>
        it.key === key
          ? {
              ...it,
              is_manual_price: true,
              manual_unit_price: newPrice,
              discounted_unit_price: newPrice,
              line_total: Math.round(newPrice * it.quantity * 100) / 100,
            }
          : it
      )
    );
  }

  const grandTotal = useMemo(() => {
    return Math.round(cart.reduce((s, it) => s + it.line_total, 0) * 100) / 100;
  }, [cart]);

  async function openInvoicePrint(invoiceId: number) {
    const res = await apiFetch<{ invoice: any; items: any[]; company: CompanySettings }>(
      `/api/billing/invoices/${invoiceId}/print-data`
    );
    setPrintData(res);
  }

    const isSelectedWalkin = useMemo(() => {
    const c = customers.find((x) => String(x.id) === customerId);
    return walkinMode || Boolean(c && c.name.toLowerCase().includes('walk-in'));
  }, [customers, customerId, walkinMode]);

  async function handleGenerateInvoice() {
    const resolvedPriceListId =
      priceListId && priceListId !== '__all_latest__'
        ? Number(priceListId)
        : cart.find((it) => !it.is_shop_item && it.price_list_id)?.price_list_id || priceLists[0]?.id;
    if (!customerId || !brandId || !resolvedPriceListId || cart.length === 0) {
      setError('Select customer, brand, price list, and add at least one product.');
      return;
    }
    if ((plumberId || referralCodeInput.trim()) && !isGenuineReferral) {
      setError('Please confirm the genuine plumber referral checkbox before generating this invoice.');
      return;
    }
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await apiFetch<{ id: number; invoice_number: string; grand_total: number }>('/api/billing/invoices', {
        method: 'POST',
        body: JSON.stringify({
          customer_id: Number(customerId),
          brand_id: Number(brandId),
          price_list_id: resolvedPriceListId,
          invoice_date: invoiceDate,
          paid_amount: Number(paidAmount || 0),
          payment_method: paymentMethod,
          notes,
          applied_discount_pct: discountPct,
          walkin_name: isSelectedWalkin ? walkinName : '',
          walkin_phone: isSelectedWalkin ? walkinPhone : '',
          save_as_customer: isSelectedWalkin ? saveAsCustomer : false,
          plumber_id: plumberId ? Number(plumberId) : undefined,
          referral_code: !plumberId && referralCodeInput.trim() ? referralCodeInput.trim() : undefined,
          is_genuine_referral: Boolean((plumberId || referralCodeInput.trim()) && isGenuineReferral),
          eligible_sales_amount: eligibleSalesAmount !== '' ? Number(eligibleSalesAmount) : undefined,
          verify_referral_now: canVerifyReferral ? verifyReferralNow : false,
          items: cart,
        }),
      });
      setSuccessMsg(`Invoice ${res.invoice_number} generated (${formatCurrency(res.grand_total, sym)}).`);
      setCart([]);
      setPaidAmount('0');
      setNotes('');
      setWalkinName('');
      setWalkinPhone('');
      setSaveAsCustomer(false);
      setWalkinMode(false);
      setPlumberId('');
      setReferralCodeInput('');
      setIsGenuineReferral(false);
      setEligibleSalesAmount('');
      setVerifyReferralNow(false);
      setStagedBrandProduct(null);
      setStagedShopItem(null);
      appStore.clearBillingDraft(user.id);
      const [invRes, custRes] = await Promise.all([
        apiFetch<{ invoices: Invoice[] }>('/api/billing/invoices'),
        apiFetch<{ customers: Customer[] }>('/api/customers'),
      ]);
      setInvoices(invRes.invoices);
      setCustomers(custRes.customers);
      await openInvoicePrint(res.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingInvoice) return;
    try {
      await apiFetch(`/api/customers/${payingInvoice.customer_id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          invoice_id: payingInvoice.id,
          amount: Number(payAmt),
          method: payMethod,
        }),
      });
      setPayingInvoice(null);
      setPayAmt('');
      const invRes = await apiFetch<{ invoices: Invoice[] }>('/api/billing/invoices');
      setInvoices(invRes.invoices);
    } catch (err: any) {
      setError(err.message);
    }
  }

  const filteredInvoices = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (inv) =>
        inv.invoice_number.toLowerCase().includes(q) ||
        inv.customer_name.toLowerCase().includes(q) ||
        inv.brand_name.toLowerCase().includes(q)
    );
  }, [invoices, historySearch]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="w-6 h-6 text-navy-800" />
            Billing &amp; Invoice Generation
          </h1>
          <p className="text-sm text-slate-500">
            Fast billing with automatic brand/customer discount calculation. Printed invoices show discounted unit prices only.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTab('new');
              setScannerOpen(true);
            }}
            className="inline-flex items-center gap-2 bg-indigo-700 hover:bg-indigo-800 text-white px-3.5 py-2 rounded-lg text-sm font-medium shadow-xs cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Scan Paper List (Photo)
          </button>
          <div className="flex bg-white border border-slate-200 rounded-lg p-1">
            <button
              onClick={() => setTab('new')}
              className={`px-4 py-1.5 rounded-md text-sm font-medium cursor-pointer ${
              tab === 'new' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            New Bill / Invoice
          </button>
          <button
            onClick={() => setTab('history')}
            className={`px-4 py-1.5 rounded-md text-sm font-medium cursor-pointer ${
              tab === 'history' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Invoice History ({invoices.length})
          </button>
          </div>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm no-print">{error}</div>}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-sm flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4" />
          {successMsg}
        </div>
      )}

      {tab === 'new' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:items-start no-print">
          {/* Left: Fixed Product Picker */}
          <div className="lg:col-span-5 space-y-4 min-w-0 lg:sticky lg:top-0 lg:max-h-[calc(100vh-10.5rem)] lg:overflow-y-auto lg:pr-1">
            <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700">Customer *</label>
                    <button
                      type="button"
                      onClick={() => {
                        const wk = customers.find((c) => c.name.toLowerCase().includes('walk-in'));
                        if (wk) setCustomerId(String(wk.id));
                        setWalkinMode(true);
                      }}
                      className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      + Walk-in Customer
                    </button>
                  </div>
                  <select
                    value={customerId}
                    onChange={(e) => {
                      setCustomerId(e.target.value);
                      setWalkinMode(false);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_name ? `${c.company_name} (${c.name})` : c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand *</label>
                  <select
                    value={brandId}
                    onChange={(e) => {
                      setBrandId(e.target.value);
                      setProductLineId('');
                      setPriceListId('__all_latest__');
                      setCatalogProducts([]);
                      setStagedBrandProduct(null);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isSelectedWalkin && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-amber-900 uppercase">Walk-in Customer Details (Printed on Bill)</span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveAsCustomer}
                        onChange={(e) => setSaveAsCustomer(e.target.checked)}
                      />
                      Save to Customers
                    </label>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={walkinName}
                      onChange={(e) => setWalkinName(e.target.value)}
                      placeholder="Customer Name (e.g. Ali Raza)"
                      className="w-full px-2.5 py-1.5 border border-amber-300 rounded text-sm bg-white"
                    />
                    <input
                      type="text"
                      value={walkinPhone}
                      onChange={(e) => setWalkinPhone(e.target.value)}
                      placeholder="Phone Number (e.g. 0300-1234567)"
                      className="w-full px-2.5 py-1.5 border border-amber-300 rounded text-sm bg-white"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Product Line (Category)</label>
                  <select
                    value={productLineId}
                    onChange={(e) => {
                      const nextLine = e.target.value;
                      setProductLineId(nextLine);
                      if (!nextLine) setPriceListId('__all_latest__');
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">All Product Lines</option>
                    {productLines.map((line) => (
                      <option key={line.id} value={line.id}>
                        {line.name} ({line.price_list_count ?? 0})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Price List Date / Version *</label>
                  <select
                    value={priceListId}
                    onChange={(e) => setPriceListId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {!productLineId && priceLists.length > 0 && (
                      <option value="__all_latest__">Latest Rates (All Product Lines)</option>
                    )}
                    {visiblePriceLists.length === 0 ? (
                      <option value="">No dated price list for this line</option>
                    ) : (
                      visiblePriceLists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.effective_date} — {pl.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-blue-800 font-semibold">Bill Discount % (Applies to All Brand Items)</div>
                  <div className="text-[10px] text-blue-700">
                    {discountSource === 'customer_override'
                      ? 'Customer Special'
                      : discountSource === 'manual_override'
                        ? 'Bill Override (editable per item too)'
                        : 'Brand Default'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={discountPct}
                    onChange={(e) => applyOverallDiscount(Number(e.target.value))}
                    aria-label="Bill Discount Percentage"
                    className="w-20 px-2 py-1 border border-blue-300 rounded-md text-right text-sm font-bold text-navy-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <span className="text-xs font-bold text-navy-900">%</span>
                  {discountSource === 'manual_override' && (
                    <button
                      type="button"
                      onClick={resetOverallDiscount}
                      title="Reset to brand/customer default discount"
                      className="p-1 text-blue-700 hover:bg-blue-100 rounded cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Fast Product Search */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-100 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setPickerMode('brand');
                    setStagedShopItem(null);
                    setAddDiscount(String(discountPct));
                  }}
                  className={`py-1.5 px-2 rounded-md text-xs font-semibold cursor-pointer transition ${
                    pickerMode === 'brand' ? 'bg-navy-800 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Brand Products ({brands.find((b) => String(b.id) === brandId)?.name || 'Brand'})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPickerMode('shop');
                    setStagedBrandProduct(null);
                    setAddDiscount('0');
                  }}
                  className={`py-1.5 px-2 rounded-md text-xs font-semibold cursor-pointer transition ${
                    pickerMode === 'shop' ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Shop Items ({shopItems.length})
                </button>
              </div>
              <div className="p-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (pickerMode === 'brand' && filteredProducts.length > 0) selectBrandProduct(filteredProducts[0]);
                        if (pickerMode === 'shop' && filteredShopItems.length > 0) selectShopItem(filteredShopItems[0]);
                      }
                    }}
                    placeholder={
                      pickerMode === 'brand'
                        ? 'Search by product name (Enter selects top match)...'
                        : 'Search shop items by name (Enter selects)...'
                    }
                    className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Add Qty</label>
                    <input
                      ref={qtyInputRef}
                      type="number"
                      min="0.01"
                      step="any"
                      value={addQty}
                      onChange={(e) => setAddQty(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (stagedBrandProduct || stagedShopItem)) {
                          e.preventDefault();
                          commitStagedItem();
                        }
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="text-[11px] font-medium text-slate-600">Item Discount %</label>
                      {pickerMode === 'brand' && Number(addDiscount) !== discountPct && (
                        <button
                          type="button"
                          onClick={() => setAddDiscount(String(discountPct))}
                          className="text-[10px] text-blue-700 hover:underline cursor-pointer"
                        >
                          Reset ({discountPct}%)
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={addDiscount}
                      onChange={(e) => setAddDiscount(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (stagedBrandProduct || stagedShopItem)) {
                          e.preventDefault();
                          commitStagedItem();
                        }
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white font-medium text-emerald-700"
                    />
                  </div>
                </div>

                {(stagedBrandProduct || stagedShopItem) ? (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wide font-semibold text-blue-700">Selected Item</div>
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {stagedBrandProduct ? stagedBrandProduct.brand_product_name : stagedShopItem?.name}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {(() => {
                          const listP = stagedBrandProduct
                            ? Number(stagedBrandProduct.list_price || 0)
                            : Number(stagedShopItem?.selling_price || 0);
                          const disc = Math.min(100, Math.max(0, Number(addDiscount) || 0));
                          const qty = Math.max(0.01, Number(addQty) || 1);
                          const net = Math.round(listP * (1 - disc / 100) * 100) / 100;
                          return `Net ${formatCurrency(net, sym)} × ${qty} = ${formatCurrency(Math.round(net * qty * 100) / 100, sym)}`;
                        })()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setStagedBrandProduct(null);
                          setStagedShopItem(null);
                        }}
                        className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={commitStagedItem}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-900 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500">
                    Click an item below to select it, adjust Qty / Discount above, then click <strong>Add</strong>.
                  </div>
                )}
              </div>
              <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100">
                {pickerMode === 'brand' ? (
                  <>
                    {filteredProducts.map((p) => {
                      const hasRate = p.list_price !== null && p.list_price !== undefined;
                      const previewDisc = Math.min(100, Math.max(0, addDiscount === '' ? discountPct : Number(addDiscount) || 0));
                      const net = hasRate ? Math.round(Number(p.list_price) * (1 - previewDisc / 100) * 100) / 100 : null;
                      const isSelected = stagedBrandProduct?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={!hasRate}
                          onClick={() => selectBrandProduct(p)}
                          className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-50 ${
                            isSelected ? 'bg-blue-100/80 border-l-4 border-l-navy-800' : 'hover:bg-blue-50/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-sm text-slate-900 flex items-center gap-1.5">
                              <span className="truncate">{p.brand_product_name}</span>
                              {isSelected && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-navy-800 text-white font-semibold shrink-0">
                                  Selected
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {p.brand_sku} {p.product_line_name ? `• ${p.product_line_name}` : ''} {p.upc ? `• ${p.upc}` : ''} {p.size ? `• ${p.size}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-semibold text-sm text-navy-900">{net !== null ? formatCurrency(net, sym) : 'No Rate'}</div>
                            <div className="text-[11px] text-slate-400">List: {hasRate ? formatCurrency(p.list_price, sym) : '-'}</div>
                          </div>
                        </button>
                      );
                    })}
                    {filteredProducts.length === 0 && (
                      <div className="p-6 text-center text-sm text-slate-400">No matching products in this price list.</div>
                    )}
                  </>
                ) : (
                  <>
                    {filteredShopItems.map((s) => {
                      const previewDisc = Math.min(100, Math.max(0, addDiscount === '' ? s.default_discount_pct : Number(addDiscount) || 0));
                      const net = Math.round(Number(s.selling_price) * (1 - previewDisc / 100) * 100) / 100;
                      const isSelected = stagedShopItem?.id === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => selectShopItem(s)}
                          className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition cursor-pointer ${
                            isSelected ? 'bg-emerald-100/80 border-l-4 border-l-emerald-700' : 'hover:bg-emerald-50/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-sm text-slate-900 flex items-center gap-1.5">
                              <span className="truncate">{s.name}</span>
                              {isSelected && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-700 text-white font-semibold shrink-0">
                                  Selected
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {s.sku} {s.size ? `• ${s.size}` : ''} • {s.unit}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-semibold text-sm text-emerald-800">{formatCurrency(net, sym)}</div>
                            <div className="text-[11px] text-slate-400">Shop Rate: {formatCurrency(s.selling_price, sym)}</div>
                          </div>
                        </button>
                      );
                    })}
                    {filteredShopItems.length === 0 && (
                      <div className="p-6 text-center text-sm text-slate-400">No matching shop items found.</div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right: Scrollable Invoice Cart & Checkout */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 flex flex-col overflow-hidden min-w-0 lg:max-h-[calc(100vh-10.5rem)]">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <h2 className="font-semibold text-slate-900">Invoice Line Items ({cart.length})</h2>
                {(cart.length > 0 || notes || walkinName || discountSource === 'manual_override') && (
                  <button
                    type="button"
                    onClick={clearDraft}
                    className="text-xs px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-slate-600 cursor-pointer"
                  >
                    Clear Draft
                  </button>
                )}
              </div>
              <span className="text-xs text-slate-500 flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5 text-navy-800 shrink-0" />
                Printed invoice hides discount % &amp; list price automatically
              </span>
            </div>

            <div className="overflow-x-auto overflow-y-auto flex-1 min-h-0">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Product</th>
                    <th className="px-3 py-2.5 text-center w-24">Qty</th>
                    <th className="px-3 py-2.5 text-right">List (Int.)</th>
                    <th className="px-3 py-2.5 text-right">Disc %</th>
                    <th className="px-3 py-2.5 text-right">Net Unit</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-2 py-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cart.map((item) => (
                    <tr key={item.key}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900 flex items-center gap-1.5">
                          <span>{item.product_name}</span>
                          {item.is_shop_item && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                              Shop Item
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400">
                          {item.unit} {item.upc ? `• ${item.upc}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={item.quantity}
                          onChange={(e) => updateQty(item.key, Number(e.target.value))}
                          className="w-20 px-2 py-1 border border-slate-300 rounded text-center text-sm"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs text-slate-400">{formatCurrency(item.list_price, sym)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={item.discount_pct}
                            onChange={(e) => updateItemDiscount(item.key, Number(e.target.value))}
                            title="Change discount % for this item"
                            className={`w-16 px-1.5 py-1 border rounded text-right text-xs font-medium ${
                              item.is_manual_price
                                ? 'border-amber-300 bg-amber-50 text-amber-800'
                                : item.discount_pct !== discountPct
                                  ? 'border-blue-400 bg-blue-50 text-blue-800'
                                  : 'border-slate-300 text-emerald-700'
                            }`}
                          />
                          <span className="text-[11px] text-slate-400">%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {canOverridePrice ? (
                          <input
                            type="number"
                            step="0.01"
                            value={item.discounted_unit_price}
                            onChange={(e) => updateManualUnitPrice(item.key, Number(e.target.value))}
                            className="w-24 px-2 py-1 border border-slate-300 rounded text-right text-sm font-medium"
                          />
                        ) : (
                          <span className="font-medium">{formatCurrency(item.discounted_unit_price, sym)}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-navy-900">{formatCurrency(item.line_total, sym)}</td>
                      <td className="px-2 py-2.5 text-center">
                        <button
                          onClick={() => setCart((prev) => prev.filter((x) => x.key !== item.key))}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {cart.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                        Click or search products on the left to add them to this bill.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Totals & Payment */}
            <div className="p-5 bg-slate-50 border-t border-slate-200 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date</label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Paid Amount</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setPaidAmount(String(grandTotal))}
                      className="px-2 py-1 text-xs bg-slate-200 hover:bg-slate-300 rounded text-slate-700 cursor-pointer"
                    >
                      Full
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Card">Card</option>
                  </select>
                </div>
                <div className="text-right flex flex-col justify-center">
                  <div className="text-xs text-slate-500">Grand Total</div>
                  <div className="text-xl font-bold text-navy-900">{formatCurrency(grandTotal, sym)}</div>
                </div>
              </div>

              {/* Plumber Referral Attribution (Optional - never auto-assigned) */}
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900">
                    <Award className="w-4 h-4 text-indigo-600" />
                    Plumber / Electrician Referral Attribution (Optional)
                  </div>
                  <span className="text-[11px] text-indigo-700">
                    Slab pts credit only after full customer payment (Paid) • Walk-ins excluded
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={plumberId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPlumberId(val);
                      const found = activePlumbers.find((p) => String(p.id) === val);
                      setReferralCodeInput(found ? found.plumber_code : '');
                      if (!val) setIsGenuineReferral(false);
                    }}
                    className="w-full px-2.5 py-1.5 border border-indigo-200 rounded-lg text-xs bg-white"
                  >
                    <option value="">No Plumber Referral (Walk-in / Direct)</option>
                    {activePlumbers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.plumber_code} — {p.full_name} ({p.membership_level})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={referralCodeInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setReferralCodeInput(val);
                      const match = activePlumbers.find(
                        (p) =>
                          p.plumber_code.toLowerCase() === val.trim().toLowerCase() ||
                          p.referral_code.toLowerCase() === val.trim().toLowerCase()
                      );
                      setPlumberId(match ? String(match.id) : '');
                      if (!val.trim()) setIsGenuineReferral(false);
                    }}
                    placeholder="Or enter Plumber ID / Referral Code (e.g. PLB-1001)"
                    className="w-full px-2.5 py-1.5 border border-indigo-200 rounded-lg text-xs bg-white"
                  />
                  <input
                    type="number"
                    min="0"
                    max={grandTotal || undefined}
                    step="0.01"
                    value={eligibleSalesAmount}
                    onChange={(e) => setEligibleSalesAmount(e.target.value)}
                    disabled={!plumberId && !referralCodeInput.trim()}
                    placeholder={`Eligible Amount (default: ${grandTotal})`}
                    className="w-full px-2.5 py-1.5 border border-indigo-200 rounded-lg text-xs bg-white disabled:bg-slate-100"
                  />
                </div>
                {(plumberId || referralCodeInput.trim()) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-indigo-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isGenuineReferral}
                        onChange={(e) => setIsGenuineReferral(e.target.checked)}
                      />
                      Confirm genuine plumber-referred customer (not an independent walk-in)
                    </label>
                    {canVerifyReferral && (
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-emerald-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={verifyReferralNow}
                          onChange={(e) => setVerifyReferralNow(e.target.checked)}
                        />
                        Verify referral immediately
                      </label>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional invoice notes / PO reference..."
                  className="w-full sm:flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
                <button
                  onClick={handleGenerateInvoice}
                  disabled={busy || cart.length === 0}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-6 py-2.5 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" />
                  {busy ? 'Generating...' : 'Generate & Print Invoice'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Invoice History Tab */
        <div className="space-y-4 no-print">
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search invoice #, customer, or brand..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Invoice #</th>
                    <th className="px-4 py-3 text-left">Date</th>
                    <th className="px-4 py-3 text-left">Customer</th>
                    <th className="px-4 py-3 text-left">Brand &amp; Price List</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-navy-900">{inv.invoice_number}</td>
                      <td className="px-4 py-3 text-slate-600">{inv.invoice_date}</td>
                      <td className="px-4 py-3 font-medium">
                        <div>{inv.customer_name}</div>
                        {inv.plumber_code && (
                          <div className="text-[11px] text-indigo-700 font-normal">
                            Ref: {inv.plumber_code}
                            {inv.payment_status !== 'Paid' && ' • Points held until Paid'}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-900">{inv.brand_name}</div>
                        <div className="text-xs text-slate-400">{inv.price_list_name}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">{formatCurrency(inv.grand_total, sym)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatCurrency(inv.paid_amount, sym)}</td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            inv.payment_status === 'Paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : inv.payment_status === 'Partial'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {inv.payment_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <button
                          onClick={() => openInvoicePrint(inv.id)}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print / PDF
                        </button>
                        {inv.payment_status !== 'Paid' && (
                          <button
                            onClick={() => {
                              setPayingInvoice(inv);
                              setPayAmt(String(Math.round((inv.grand_total - inv.paid_amount) * 100) / 100));
                            }}
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 ml-1.5 cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" /> Pay
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payingInvoice && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold">Record Payment — {payingInvoice.invoice_number}</h3>
              <button onClick={() => setPayingInvoice(null)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-5 space-y-4">
              <div className="text-sm text-slate-600">
                Balance Due:{' '}
                <strong className="text-slate-900">
                  {formatCurrency(payingInvoice.grand_total - payingInvoice.paid_amount, sym)}
                </strong>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={payAmt}
                  onChange={(e) => setPayAmt(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Card">Card</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPayingInvoice(null)} className="px-4 py-2 text-sm border rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-emerald-700 text-white rounded-lg cursor-pointer">
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print / PDF Customer Invoice Modal (NEVER displays discount % or discount amount!) */}
      {printData && (
        <div className="print-backdrop fixed inset-0 bg-slate-900/60 z-50 flex items-start justify-center p-4 py-6 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-3xl w-full shadow-2xl overflow-hidden print-container my-auto">
            <div className="px-6 py-3 bg-slate-100 border-b flex flex-wrap items-center justify-between gap-2 no-print sticky top-0 z-10">
              <span className="text-sm font-semibold text-slate-800">
                Customer Invoice Preview — {printData.invoice.invoice_number}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportInvoicePdf(printData.invoice, printData.items, printData.company)}
                  className="inline-flex items-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white px-3 py-1.5 rounded text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => printInvoiceHtml(printData.invoice, printData.items, printData.company)}
                  className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-300 px-3 py-1.5 rounded text-xs font-medium cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => setPrintData(null)}
                  className="px-2.5 py-1.5 text-slate-500 hover:text-slate-900 text-sm cursor-pointer"
                  title="Close Preview"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="p-8 space-y-6">
              {/* Company Header */}
              <div className="flex justify-between items-start border-b-2 border-navy-900 pb-5">
                <div>
                  <h2 className="text-2xl font-bold text-navy-900">{printData.company.company_name}</h2>
                  <p className="text-xs text-slate-600 mt-0.5">{printData.company.tagline}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    {printData.company.address} • {printData.company.phone}
                  </p>
                  {printData.company.tax_number && (
                    <p className="text-xs text-slate-500">Tax / NTN: {printData.company.tax_number}</p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-2xl font-bold tracking-wide text-navy-900">INVOICE</div>
                  <div className="text-sm font-semibold text-slate-800 mt-1">#{printData.invoice.invoice_number}</div>
                  <div className="text-xs text-slate-500">Date: {printData.invoice.invoice_date}</div>
                  <div className="text-xs text-slate-500">Brand: {printData.invoice.brand_name}</div>
                </div>
              </div>

              {/* Customer Info */}
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-xs font-bold uppercase text-slate-500 mb-1">Bill To</div>
                  <div className="font-semibold text-slate-900">
                    {printData.invoice.customer_company || printData.invoice.customer_name}
                  </div>
                  {printData.invoice.customer_company && (
                    <div className="text-xs text-slate-600">Attn: {printData.invoice.customer_name}</div>
                  )}
                  <div className="text-xs text-slate-600">
                    {[printData.invoice.customer_address, printData.invoice.customer_city].filter(Boolean).join(', ')}
                  </div>
                  {printData.invoice.customer_phone && (
                    <div className="text-xs text-slate-600">Phone: {printData.invoice.customer_phone}</div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase text-slate-500 mb-1">Payment Status</div>
                  <div className="font-semibold text-slate-900">{printData.invoice.payment_status}</div>
                </div>
              </div>

              {/* Strict Customer Table: Product Name, Unit, Qty, Unit Price, Total Amount ONLY */}
              <table className="w-full text-sm border border-slate-300">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-3 py-2.5 text-center w-10">#</th>
                    <th className="px-3 py-2.5 text-left">Product Name</th>
                    <th className="px-3 py-2.5 text-center w-20">Unit</th>
                    <th className="px-3 py-2.5 text-right w-20">Qty</th>
                    <th className="px-3 py-2.5 text-right w-32">Unit Price</th>
                    <th className="px-3 py-2.5 text-right w-36">Total Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {printData.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 text-center text-slate-500">{idx + 1}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{it.product_name}</td>
                      <td className="px-3 py-2 text-center text-slate-600">{it.unit}</td>
                      <td className="px-3 py-2 text-right">{it.quantity}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(it.unit_price, sym)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatCurrency(it.line_total, sym)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals */}
              <div className="flex justify-end">
                <div className="w-72 space-y-1.5 text-sm">
                  <div className="flex justify-between font-bold text-base text-navy-900 border-t border-slate-300 pt-2">
                    <span>Grand Total:</span>
                    <span>{formatCurrency(printData.invoice.grand_total, sym)}</span>
                  </div>
                  {printData.invoice.paid_amount > 0 && (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>Paid Amount:</span>
                        <span>{formatCurrency(printData.invoice.paid_amount, sym)}</span>
                      </div>
                      <div className="flex justify-between font-semibold text-slate-800">
                        <span>Balance Due:</span>
                        <span>{formatCurrency(Math.max(0, printData.invoice.grand_total - printData.invoice.paid_amount), sym)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {printData.invoice.notes && (
                <div className="text-xs text-slate-600 border-t pt-3">
                  <strong>Notes:</strong> {printData.invoice.notes}
                </div>
              )}

              {printData.company.invoice_footer_note && (
                <div className="text-center text-xs text-slate-400 border-t pt-4">
                  {printData.company.invoice_footer_note}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      <PaperSlipScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        brands={brands}
        defaultBrandId={brandId}
        customerId={customerId}
        currencySymbol={sym}
        mode="billing"
        onApplyToInvoice={(chosenBrandId, items) => {
          setTab('new');
          setBrandId(String(chosenBrandId));
          setProductLineId('');
          setPriceListId('__all_latest__');
          setCart(items);
          setSuccessMsg(`Loaded ${items.length} scanned item(s) from paper list into Invoice.`);
        }}
        onApplyToQuotation={
          onSendSlipToQuotation
            ? (chosenBrandId, items) => onSendSlipToQuotation(chosenBrandId, items)
            : undefined
        }
      />
    </div>
  );
}
