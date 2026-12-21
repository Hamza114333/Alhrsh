import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Plus,
  Search,
  Edit2,
  Trash2,
  GitCompareArrows,
  History,
  ArrowRightCircle,
  Download,
  Check,
  Share2,
  Camera,
  RotateCcw,
} from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import { hasPermission } from '../permissions';
import { exportQuotationPdf } from '../pdfExport';
import { appStore, QuotationDraft } from '../store/appStore';
import PaperSlipScannerModal from '../components/PaperSlipScannerModal';
import { Brand, BrandProduct, BrandProductLine, CompanySettings, Customer, LineItemDraft, PriceList, Quotation, ShopItem, User } from '../types';

interface Props {
  user: User;
  company: CompanySettings;
  pendingSlipImport?: { brandId: number; items: LineItemDraft[] } | null;
  onSlipImportConsumed?: () => void;
  onSendSlipToBilling?: (brandId: number, items: LineItemDraft[]) => void;
  onCompareBrand: (quotationId: number) => void;
  onCompareHistory: (quotationId: number) => void;
  onGoToBilling: () => void;
}

export default function QuotationsPage({
  user,
  company,
  pendingSlipImport,
  onSlipImportConsumed,
  onSendSlipToBilling,
  onCompareBrand,
  onCompareHistory,
  onGoToBilling,
}: Props) {
  const sym = company.currency_symbol || 'Rs.';
  const initialDraft = useMemo(() => appStore.getQuotationDraft(user.id), [user.id]);

  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [productLines, setProductLines] = useState<BrandProductLine[]>([]);
  const [priceLists, setPriceLists] = useState<PriceList[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<BrandProduct[]>([]);
  const [shopItems, setShopItems] = useState<ShopItem[]>([]);
  const [pickerMode, setPickerMode] = useState<'brand' | 'shop'>('brand');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Builder / Editor mode (auto-restored from unsaved draft if left open)
  const [editorOpen, setEditorOpen] = useState(() => Boolean(initialDraft?.editorOpen));
  const [editingId, setEditingId] = useState<number | null>(() => (initialDraft?.editingId ?? null));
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
  const [qStatus, setQStatus] = useState<'Draft' | 'Sent' | 'Approved' | 'Cancelled'>(() => initialDraft?.qStatus || 'Draft');
  const [validUntil, setValidUntil] = useState(() => initialDraft?.validUntil || '');
  const [notes, setNotes] = useState(() => initialDraft?.notes || '');
  const [productQuery, setProductQuery] = useState('');
  const [stagedBrandProduct, setStagedBrandProduct] = useState<BrandProduct | null>(null);
  const [stagedShopItem, setStagedShopItem] = useState<ShopItem | null>(null);
  const [cart, setCart] = useState<LineItemDraft[]>(() => (Array.isArray(initialDraft?.cart) ? initialDraft.cart : []));
  const [busy, setBusy] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const qtyInputRef = useRef<HTMLInputElement>(null);
  const restoredDiscountPairRef = useRef<string | null>(
    initialDraft?.editorOpen && (initialDraft.cart?.length || initialDraft.discountSource === 'manual_override')
      ? `${initialDraft.customerId || ''}::${initialDraft.brandId || ''}`
      : null
  );
  const restoredPriceListRef = useRef<string | null>(initialDraft?.editorOpen ? initialDraft?.priceListId || null : null);

  const canOverridePrice = hasPermission(user, 'override_prices') || company.allow_operator_price_override === 1;

  const loadRefs = useCallback(async (signal?: AbortSignal) => {
    const [cRes, bRes, sRes] = await Promise.all([
      apiFetch<{ customers: Customer[] }>('/api/customers', { signal }),
      apiFetch<{ brands: Brand[] }>('/api/catalog/brands', { signal }),
      apiFetch<{ shop_items: ShopItem[] }>('/api/catalog/shop-items', { signal }),
    ]);
    if (signal?.aborted) return;
    setCustomers(cRes.customers);
    setBrands(bRes.brands);
    setShopItems(sRes.shop_items);
  }, []);

  const loadQuotations = useCallback(
    async (signal?: AbortSignal) => {
      const qRes = await apiFetch<{ quotations: Quotation[] }>(
        `/api/billing/quotations?q=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`,
        { signal }
      );
      if (!signal?.aborted) setQuotations(qRes.quotations);
    },
    [search, statusFilter]
  );

  async function loadAll() {
    await Promise.all([loadQuotations(), loadRefs()]);
  }

  useEffect(() => {
    const controller = new AbortController();
    loadRefs(controller.signal).catch((e) => {
      if (e?.name !== 'AbortError') setError(e.message);
    });
    return () => controller.abort();
  }, [loadRefs]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      loadQuotations(controller.signal).catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      });
    }, search.trim() ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadQuotations, search]);

  useEffect(() => {
    if (pendingSlipImport && pendingSlipImport.items.length > 0 && brands.length > 0) {
      restoredDiscountPairRef.current = null;
      restoredPriceListRef.current = null;
      setEditingId(null);
      if (!customerId && customers[0]) setCustomerId(String(customers[0].id));
      setWalkinMode(false);
      setWalkinName('');
      setWalkinPhone('');
      setSaveAsCustomer(false);
      setBrandId(String(pendingSlipImport.brandId));
      setProductLineId('');
      setPriceListId('__all_latest__');
      setQStatus('Draft');
      setValidUntil(new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10));
      setNotes('');
      setCart(pendingSlipImport.items);
      setStagedBrandProduct(null);
      setStagedShopItem(null);
      setEditorOpen(true);
      setSuccessMsg(`Loaded ${pendingSlipImport.items.length} scanned item(s) into Quotation.`);
      onSlipImportConsumed?.();
    }
  }, [pendingSlipImport, brands.length, customers.length]);

  // Persist unsaved quotation draft across menu navigation in Pinia-style in-memory store
  useEffect(() => {
    const hasWork =
      editorOpen &&
      (cart.length > 0 ||
        Boolean(walkinName.trim()) ||
        Boolean(walkinPhone.trim()) ||
        Boolean(notes.trim()) ||
        editingId !== null ||
        discountSource === 'manual_override');
    if (!hasWork) {
      if (!editorOpen) {
        appStore.clearQuotationDraft(user.id);
      } else if (cart.length === 0 && !walkinName.trim() && !notes.trim() && editingId === null) {
        appStore.setQuotationDraft(user.id, {
          editorOpen: true,
          customerId,
          brandId,
          productLineId,
          priceListId,
          discountPct,
          discountSource,
          qStatus,
          validUntil,
        });
      }
      return;
    }
    const payload: QuotationDraft = {
      editorOpen,
      editingId,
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
      qStatus,
      validUntil,
      notes,
      cart,
    };
    appStore.setQuotationDraft(user.id, payload);
  }, [
    user.id,
    editorOpen,
    editingId,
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
    qStatus,
    validUntil,
    notes,
    cart,
  ]);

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
          const keepEditingList = editingId && plRes.price_lists.some((pl) => String(pl.id) === priceListId);
          if (!keepEditingList) {
            setPriceListId(plRes.price_lists.length > 0 ? '__all_latest__' : '');
          }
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
      if (!editingId && priceLists.length > 0 && !priceListId) {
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
  }, [visiblePriceLists, productLineId, editingId, priceLists.length]);

  useEffect(() => {
    if (!brandId) return;
    const pairKey = `${customerId || ''}::${brandId}`;
    if (restoredDiscountPairRef.current === pairKey) {
      restoredDiscountPairRef.current = null;
      return;
    }
    restoredDiscountPairRef.current = null;
    apiFetch<{ discount_pct: number; source?: string }>(`/api/billing/effective-discount?brand_id=${brandId}&customer_id=${customerId || ''}`)
      .then((res) => {
        setDiscountPct(res.discount_pct);
        setDiscountSource(res.source || 'brand_default');
        setAddDiscount(String(res.discount_pct));
        setCart((prev) =>
          prev.map((it) => {
            if (it.is_shop_item || it.is_manual_price || it.is_custom_discount) return it;
            const unitDisc = Math.round(it.list_price * (1 - res.discount_pct / 100) * 100) / 100;
            return {
              ...it,
              discount_pct: res.discount_pct,
              discounted_unit_price: unitDisc,
              line_total: Math.round(unitDisc * it.quantity * 100) / 100,
            };
          })
        );
      })
      .catch((err: any) => setError(err.message));
  }, [customerId, brandId]);

  useEffect(() => {
    if (!brandId || !priceListId) {
      setCatalogProducts([]);
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({ brand_id: brandId });
    if (priceListId !== '__all_latest__') {
      params.set('price_list_id', priceListId);
    }
    if (productLineId) {
      params.set('product_line_id', productLineId);
    }
    apiFetch<{ products: BrandProduct[] }>(`/api/catalog/products?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setCatalogProducts(res.products);
      })
      .catch((err: any) => setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [brandId, priceListId, productLineId]);

  function startNewQuotation() {
    restoredDiscountPairRef.current = null;
    restoredPriceListRef.current = null;
    setEditingId(null);
    setCustomerId(customers[0] ? String(customers[0].id) : '');
    setWalkinMode(false);
    setWalkinName('');
    setWalkinPhone('');
    setSaveAsCustomer(false);
    setBrandId(brands[0] ? String(brands[0].id) : '');
    setProductLineId('');
    setPriceListId('__all_latest__');
    setCatalogProducts([]);
    setDiscountSource('');
    setQStatus('Draft');
    setValidUntil(new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10));
    setNotes('');
    setStagedBrandProduct(null);
    setStagedShopItem(null);
    setCart([]);
    setEditorOpen(true);
  }

  async function openEditQuotation(id: number) {
    setError('');
    try {
      const res = await apiFetch<{ quotation: any; items: any[] }>(`/api/billing/quotations/${id}`);
      restoredDiscountPairRef.current = `${res.quotation.customer_id}::${res.quotation.brand_id}`;
      restoredPriceListRef.current = String(res.quotation.price_list_id);
      setEditingId(id);
      setCustomerId(String(res.quotation.customer_id));
      setWalkinMode(Boolean(res.quotation.walkin_name || res.quotation.walkin_phone));
      setWalkinName(res.quotation.walkin_name || '');
      setWalkinPhone(res.quotation.walkin_phone || '');
      setSaveAsCustomer(false);
      setBrandId(String(res.quotation.brand_id));
      setProductLineId('');
      setPriceListId(String(res.quotation.price_list_id));
      setDiscountPct(res.quotation.applied_discount_pct);
      setDiscountSource('manual_override');
      setAddDiscount(String(res.quotation.applied_discount_pct));
      setQStatus(res.quotation.status === 'Converted' ? 'Approved' : res.quotation.status);
      setValidUntil(res.quotation.valid_until || '');
      setNotes(res.quotation.notes || '');
      setStagedBrandProduct(null);
      setStagedShopItem(null);
      setCart(
        res.items.map((it) => ({
          key: `${it.id}-${it.brand_product_id || it.shop_item_id || 'x'}`,
          brand_product_id: it.brand_product_id,
          universal_product_id: it.universal_product_id,
          is_shop_item: it.is_shop_item === 1,
          shop_item_id: it.shop_item_id || null,
          upc: it.upc,
          product_name: it.product_name,
          brand_name: it.brand_name,
          unit: it.unit,
          quantity: it.quantity,
          list_price: it.list_price,
          discount_pct: it.discount_pct,
          discounted_unit_price: it.discounted_unit_price,
          line_total: it.line_total,
          is_manual_price: it.is_manual_price === 1,
          is_custom_discount: it.is_shop_item === 1 || it.discount_pct !== res.quotation.applied_discount_pct,
          manual_unit_price: it.is_manual_price === 1 ? it.discounted_unit_price : undefined,
        }))
      );
      setEditorOpen(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to open quotation for editing.');
    }
  }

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
      prev.map((it) => {
        if (it.is_shop_item || it.is_manual_price) return it;
        const unitDisc = Math.round(it.list_price * (1 - nextDisc / 100) * 100) / 100;
        return {
          ...it,
          is_custom_discount: false,
          discount_pct: nextDisc,
          discounted_unit_price: unitDisc,
          line_total: Math.round(unitDisc * it.quantity * 100) / 100,
        };
      })
    );
  }

  function resetOverallDiscount() {
    if (!brandId) return;
    apiFetch<{ discount_pct: number; source?: string }>(
      `/api/billing/effective-discount?brand_id=${brandId}&customer_id=${customerId || ''}`
    )
      .then((res) => {
        setDiscountPct(res.discount_pct);
        setDiscountSource(res.source || 'brand_default');
        if (pickerMode === 'brand' && !stagedShopItem) {
          setAddDiscount(String(res.discount_pct));
        }
        setCart((prev) =>
          prev.map((it) => {
            if (it.is_shop_item || it.is_manual_price) return it;
            const unitDisc = Math.round(it.list_price * (1 - res.discount_pct / 100) * 100) / 100;
            return {
              ...it,
              is_custom_discount: false,
              discount_pct: res.discount_pct,
              discounted_unit_price: unitDisc,
              line_total: Math.round(unitDisc * it.quantity * 100) / 100,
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
    setNotes('');
    setWalkinName('');
    setWalkinPhone('');
    setSaveAsCustomer(false);
    setWalkinMode(false);
    setStagedBrandProduct(null);
    setStagedShopItem(null);
    appStore.clearQuotationDraft(user.id);
    resetOverallDiscount();
  }

  function addShopItem(s: ShopItem) {
    const qtyToAdd = Math.max(0.01, Number(addQty) || 1);
    const discToUse = Math.min(100, Math.max(0, addDiscount === '' ? s.default_discount_pct : Number(addDiscount)));
    if (Number.isNaN(discToUse)) {
      setError('Please enter a valid discount percentage (0 - 100).');
      return;
    }
    setError('');
    const listP = Number(s.selling_price);
    const unitDisc = Math.round(listP * (1 - discToUse / 100) * 100) / 100;
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.is_shop_item && x.shop_item_id === s.id && !x.is_manual_price && x.discount_pct === discToUse);
      if (idx >= 0) {
        return prev.map((x, i) => {
          if (i !== idx) return x;
          const nextQty = Math.round((x.quantity + qtyToAdd) * 100) / 100;
          return { ...x, quantity: nextQty, line_total: Math.round(x.discounted_unit_price * nextQty * 100) / 100 };
        });
      }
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

  function addProduct(p: BrandProduct) {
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
    const listP = Number(p.list_price);
    const unitDisc = Math.round(listP * (1 - discToUse / 100) * 100) / 100;
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.brand_product_id === p.id && !x.is_manual_price && x.discount_pct === discToUse);
      if (idx >= 0) {
        return prev.map((x, i) => {
          if (i !== idx) return x;
          const nextQty = Math.round((x.quantity + qtyToAdd) * 100) / 100;
          return { ...x, quantity: nextQty, line_total: Math.round(x.discounted_unit_price * nextQty * 100) / 100 };
        });
      }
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
      addProduct(stagedBrandProduct);
      return;
    }
    if (stagedShopItem) {
      addShopItem(stagedShopItem);
    }
  }

  function updateItemDiscount(key: string, newDiscRaw: number) {
    const newDisc = Math.min(100, Math.max(0, Number.isNaN(newDiscRaw) ? 0 : newDiscRaw));
    setCart((prev) =>
      prev.map((x) => {
        if (x.key !== key) return x;
        const unitDisc = Math.round(x.list_price * (1 - newDisc / 100) * 100) / 100;
        return {
          ...x,
          is_manual_price: false,
          manual_unit_price: undefined,
          is_custom_discount: newDisc !== discountPct,
          discount_pct: newDisc,
          discounted_unit_price: unitDisc,
          line_total: Math.round(unitDisc * x.quantity * 100) / 100,
        };
      })
    );
  }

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

  const grandTotal = useMemo(() => Math.round(cart.reduce((s, it) => s + it.line_total, 0) * 100) / 100, [cart]);

  const isSelectedWalkin = useMemo(() => {
    const c = customers.find((x) => String(x.id) === customerId);
    return walkinMode || Boolean(c && c.name.toLowerCase().includes('walk-in'));
  }, [customers, customerId, walkinMode]);

  async function saveQuotation() {
    const resolvedPriceListId =
      priceListId && priceListId !== '__all_latest__'
        ? Number(priceListId)
        : cart.find((it) => !it.is_shop_item && it.price_list_id)?.price_list_id || priceLists[0]?.id;
    if (!customerId || !brandId || !resolvedPriceListId || cart.length === 0) {
      setError('Customer, brand, price list, and at least one item are required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        customer_id: Number(customerId),
        brand_id: Number(brandId),
        price_list_id: resolvedPriceListId,
        status: qStatus,
        valid_until: validUntil,
        notes,
        applied_discount_pct: discountPct,
        walkin_name: isSelectedWalkin ? walkinName : '',
        walkin_phone: isSelectedWalkin ? walkinPhone : '',
        save_as_customer: isSelectedWalkin && !editingId ? saveAsCustomer : false,
        items: cart,
      };
      if (editingId) {
        await apiFetch(`/api/billing/quotations/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        setSuccessMsg('Quotation updated successfully.');
      } else {
        const res = await apiFetch<{ id: number; quotation_number: string }>('/api/billing/quotations', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccessMsg(`Created quotation ${res.quotation_number}.`);
      }
      setCart([]);
      setNotes('');
      setStagedBrandProduct(null);
      setStagedShopItem(null);
      appStore.clearQuotationDraft(user.id);
      setEditorOpen(false);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function convertToInvoice(q: Quotation) {
    if (!confirm(`Convert quotation ${q.quotation_number} (${formatCurrency(q.grand_total, sym)}) into a final Invoice?`)) return;
    try {
      const res = await apiFetch<{ invoice_number: string }>(`/api/billing/quotations/${q.id}/convert-to-invoice`, {
        method: 'POST',
        body: JSON.stringify({ paid_amount: 0 }),
      });
      setSuccessMsg(`Converted ${q.quotation_number} into Invoice ${res.invoice_number}.`);
      await loadAll();
      if (confirm(`Invoice ${res.invoice_number} created! Go to Billing & Invoices to print/view it?`)) {
        onGoToBilling();
      }
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleExportPdf(q: Quotation) {
    setError('');
    try {
      const res = await apiFetch<{ quotation: any; items: any[] }>(`/api/billing/quotations/${q.id}`);
      exportQuotationPdf(res.quotation, res.items, company);
    } catch (err: any) {
      setError(err?.message || 'Failed to export quotation PDF.');
    }
  }

  async function handleShareText(q: Quotation) {
    setError('');
    try {
      const res = await apiFetch<{ quotation: any; items: any[] }>(`/api/billing/quotations/${q.id}`);
      const lines = [
        `*${company.company_name}*`,
        `Quotation: ${res.quotation.quotation_number}`,
        `Customer: ${res.quotation.customer_company || res.quotation.customer_name}`,
        `Brand: ${res.quotation.brand_name}`,
        `---`,
        ...res.items.map(
          (it: any, idx: number) =>
            `${idx + 1}. ${it.product_name} x ${it.quantity} ${it.unit} = ${formatCurrency(it.line_total, sym)}`
        ),
        `---`,
        `*Grand Total: ${formatCurrency(res.quotation.grand_total, sym)}*`,
      ].join('\n');
      await navigator.clipboard?.writeText(lines);
      setSuccessMsg(`Copied ${q.quotation_number} summary to clipboard for WhatsApp / Email sharing.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to copy quotation summary.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-6 h-6 text-navy-800" />
            Quotation Management
          </h1>
          <p className="text-sm text-slate-500">
            Create quotations, compare across brands via Universal Product Codes, compare historical rates, or convert to invoices.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-2 bg-indigo-700 hover:bg-indigo-800 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Scan Paper List (Photo)
          </button>
          <button
            onClick={startNewQuotation}
            className="inline-flex items-center gap-2 bg-navy-800 hover:bg-navy-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Quotation
          </button>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>}
      {successMsg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-sm">{successMsg}</div>}

      {!editorOpen ? (
        <>
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadAll()}
                placeholder="Search quotation #, customer, or brand..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="">All Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Sent">Sent</option>
              <option value="Approved">Approved</option>
              <option value="Converted">Converted</option>
            </select>
            <button onClick={loadAll} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-sm font-medium cursor-pointer">
              Search
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-navy-900 text-white text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Quotation #</th>
                    <th className="px-4 py-3 text-left">Customer</th>
                    <th className="px-4 py-3 text-left">Brand &amp; Price List</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-center">Compare &amp; Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quotations.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-navy-900">{q.quotation_number}</div>
                        <div className="text-xs text-slate-400">{q.created_at.slice(0, 10)}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">{q.customer_name}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{q.brand_name}</div>
                        <div className="text-xs text-slate-500">
                          {q.price_list_name} ({q.applied_discount_pct}% disc)
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900">{formatCurrency(q.grand_total, sym)}</td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            q.status === 'Converted'
                              ? 'bg-emerald-50 text-emerald-700'
                              : q.status === 'Approved'
                                ? 'bg-blue-50 text-blue-700'
                                : q.status === 'Sent'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {q.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          <button
                            onClick={() => onCompareBrand(q.id)}
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-medium cursor-pointer"
                            title="Compare This Quotation With Another Brand"
                          >
                            <GitCompareArrows className="w-3.5 h-3.5" /> Compare Brands
                          </button>
                          <button
                            onClick={() => onCompareHistory(q.id)}
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-medium cursor-pointer"
                            title="Historical Rate Comparison"
                          >
                            <History className="w-3.5 h-3.5" /> History
                          </button>
                          <button
                            onClick={() => openEditQuotation(q.id)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Edit Quotation"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleExportPdf(q)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Export PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleShareText(q)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                            title="Copy Summary to Share"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                          {q.status !== 'Converted' && (
                            <button
                              onClick={() => convertToInvoice(q)}
                              className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-medium cursor-pointer"
                              title="Convert to Invoice"
                            >
                              <ArrowRightCircle className="w-3.5 h-3.5" /> Convert
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {quotations.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No quotations found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Quotation Editor */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-4 min-w-0">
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
                        {c.company_name || c.name}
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
                    <span className="text-[11px] font-semibold text-amber-900 uppercase">Walk-in Customer Details</span>
                    {!editingId && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveAsCustomer}
                          onChange={(e) => setSaveAsCustomer(e.target.checked)}
                        />
                        Save to Customers
                      </label>
                    )}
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
              <div className="grid grid-cols-2 gap-3">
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={qStatus}
                    onChange={(e) => setQStatus(e.target.value as any)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Sent">Sent</option>
                    <option value="Approved">Approved</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
                <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold text-blue-800">Applied Discount %</div>
                    <div className="text-[10px] text-blue-700">Updates all brand items</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={discountPct}
                      onChange={(e) => applyOverallDiscount(Number(e.target.value))}
                      aria-label="Quotation Discount Percentage"
                      className="w-18 px-2 py-1 border border-blue-300 rounded-md text-right text-sm font-bold text-navy-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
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
            </div>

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
              <div className="p-3 border-b bg-slate-50 space-y-2.5">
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
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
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
              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                {pickerMode === 'brand' ? (
                  filteredProducts.map((p) => {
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
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 cursor-pointer disabled:opacity-50 ${
                          isSelected ? 'bg-blue-100/80 border-l-4 border-l-navy-800' : 'hover:bg-blue-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-sm flex items-center gap-1.5">
                            <span className="truncate">{p.brand_product_name}</span>
                            {isSelected && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-navy-800 text-white font-semibold shrink-0">
                                Selected
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400 truncate">
                            {p.brand_sku} {p.product_line_name ? `• ${p.product_line_name}` : ''} {p.upc ? `• ${p.upc}` : ''}
                          </div>
                        </div>
                        <div className="font-semibold text-sm text-navy-900 shrink-0">{net !== null ? formatCurrency(net, sym) : '-'}</div>
                      </button>
                    );
                  })
                ) : (
                  filteredShopItems.map((s) => {
                    const previewDisc = Math.min(100, Math.max(0, addDiscount === '' ? s.default_discount_pct : Number(addDiscount) || 0));
                    const net = Math.round(Number(s.selling_price) * (1 - previewDisc / 100) * 100) / 100;
                    const isSelected = stagedShopItem?.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => selectShopItem(s)}
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 cursor-pointer ${
                          isSelected ? 'bg-emerald-100/80 border-l-4 border-l-emerald-700' : 'hover:bg-emerald-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-sm flex items-center gap-1.5">
                            <span className="truncate">{s.name}</span>
                            {isSelected && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-700 text-white font-semibold shrink-0">
                                Selected
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400 truncate">
                            {s.sku} {s.size ? `• ${s.size}` : ''} • {s.unit}
                          </div>
                        </div>
                        <div className="font-semibold text-sm text-emerald-800 shrink-0">{formatCurrency(net, sym)}</div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 flex flex-col overflow-hidden min-w-0">
            <div className="px-4 sm:px-5 py-3.5 border-b bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h2 className="font-semibold text-slate-900">
                  {editingId ? 'Edit Quotation' : 'New Quotation'} ({cart.length})
                </h2>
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
              <button onClick={() => setEditorOpen(false)} className="text-xs text-slate-600 hover:underline cursor-pointer">
                ← Back to Quotations List
              </button>
            </div>
            <div className="overflow-x-auto overflow-y-auto max-h-[380px] lg:max-h-[430px] flex-1">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-center w-24">Qty</th>
                    <th className="px-3 py-2 text-right w-24">Disc %</th>
                    <th className="px-3 py-2 text-right">Net Unit</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cart.map((it) => (
                    <tr key={it.key}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium flex items-center gap-1.5">
                          <span>{it.product_name}</span>
                          {it.is_shop_item && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                              Shop Item
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400">
                          List: {formatCurrency(it.list_price, sym)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={it.quantity}
                          onChange={(e) => {
                            const qty = Math.max(0.01, Number(e.target.value));
                            setCart((prev) =>
                              prev.map((x) =>
                                x.key === it.key ? { ...x, quantity: qty, line_total: Math.round(x.discounted_unit_price * qty * 100) / 100 } : x
                              )
                            );
                          }}
                          className="w-20 px-2 py-1 border border-slate-300 rounded text-center text-sm"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={it.discount_pct}
                            onChange={(e) => updateItemDiscount(it.key, Number(e.target.value))}
                            title="Change discount % for this item"
                            className={`w-16 px-1.5 py-1 border rounded text-right text-xs font-medium ${
                              it.is_manual_price
                                ? 'border-amber-300 bg-amber-50 text-amber-800'
                                : it.discount_pct !== discountPct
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
                            value={it.discounted_unit_price}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCart((prev) =>
                                prev.map((x) =>
                                  x.key === it.key
                                    ? {
                                        ...x,
                                        is_manual_price: true,
                                        manual_unit_price: val,
                                        discounted_unit_price: val,
                                        line_total: Math.round(val * x.quantity * 100) / 100,
                                      }
                                    : x
                                )
                              );
                            }}
                            className="w-24 px-2 py-1 border border-slate-300 rounded text-right text-sm"
                          />
                        ) : (
                          formatCurrency(it.discounted_unit_price, sym)
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">{formatCurrency(it.line_total, sym)}</td>
                      <td className="px-2 py-2.5 text-center">
                        <button onClick={() => setCart((p) => p.filter((x) => x.key !== it.key))} className="text-slate-400 hover:text-red-600 cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {cart.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        Add products from the left panel to build this quotation.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-5 bg-slate-50 border-t space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Valid Until</label>
                  <input
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm bg-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div>
                  <span className="text-xs text-slate-500">Grand Total: </span>
                  <span className="text-xl font-bold text-navy-900">{formatCurrency(grandTotal, sym)}</span>
                </div>
                <div className="flex gap-2">
                  {editingId && (
                    <button
                      type="button"
                      onClick={() => onCompareBrand(editingId)}
                      className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-800 border border-blue-200 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer"
                    >
                      <GitCompareArrows className="w-4 h-4" /> Compare With Another Brand
                    </button>
                  )}
                  <button
                    onClick={saveQuotation}
                    disabled={busy || cart.length === 0}
                    className="inline-flex items-center gap-1.5 bg-navy-800 hover:bg-navy-900 text-white px-5 py-2 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" /> {busy ? 'Saving...' : 'Save Quotation'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      <PaperSlipScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        brands={brands}
        defaultBrandId={brandId || (brands[0] ? String(brands[0].id) : '')}
        customerId={customerId || (customers[0] ? String(customers[0].id) : '')}
        currencySymbol={sym}
        mode="quotation"
        onApplyToQuotation={(chosenBrandId, items) => {
          if (!editorOpen) {
            setEditingId(null);
            if (!customerId && customers[0]) setCustomerId(String(customers[0].id));
            setQStatus('Draft');
            setValidUntil(new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10));
            setEditorOpen(true);
          }
          setBrandId(String(chosenBrandId));
          setProductLineId('');
          setPriceListId('__all_latest__');
          setCart(items);
          setSuccessMsg(`Loaded ${items.length} scanned item(s) into Quotation.`);
        }}
        onApplyToInvoice={
          onSendSlipToBilling
            ? (chosenBrandId, items) => onSendSlipToBilling(chosenBrandId, items)
            : undefined
        }
      />
    </div>
  );
}
