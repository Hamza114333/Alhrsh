import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Receipt,
  FileText,
  GitCompareArrows,
  History,
  Layers,
  Building,
  FileSpreadsheet,
  Users,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  Wrench,
  Award,
  Gift,
  Crown,
  ReceiptText,
  KeyRound,
  Landmark,
} from 'lucide-react';
import { apiFetch, HAS_EXTERNAL_API, setToken } from './api';
import { hasAnyPermission, hasPermission } from './permissions';
import { appStore, DEFAULT_COMPANY, useAppStore } from './store/appStore';
import { LineItemDraft, User } from './types';
import LoginPage from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const BillingPage = lazy(() => import('./pages/BillingPage'));
const QuotationsPage = lazy(() => import('./pages/QuotationsPage'));
const BrandComparisonPage = lazy(() => import('./pages/BrandComparisonPage'));
const HistoricalComparisonPage = lazy(() => import('./pages/HistoricalComparisonPage'));
const UniversalCatalogPage = lazy(() => import('./pages/UniversalCatalogPage'));
const BrandsPage = lazy(() => import('./pages/BrandsPage'));
const PriceListsPage = lazy(() => import('./pages/PriceListsPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const ShopItemsPage = lazy(() => import('./pages/ShopItemsPage'));
const LoyaltyAdminPage = lazy(() => import('./pages/LoyaltyAdminPage'));
const PlumberPortalPage = lazy(() => import('./pages/PlumberPortalPage'));
const SupplierAccountPage = lazy(() => import('./pages/SupplierAccountPage'));

const PageLoader = (
  <div className="py-16 flex items-center justify-center text-sm text-slate-500">Loading module...</div>
);

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'supplier-accounts', label: 'Dura Flow Account', icon: Landmark },
  { id: 'loyalty', label: 'Plumber Loyalty & Rewards', icon: Award },
  { id: 'billing', label: 'Quick Billing & Invoices', icon: Receipt },
  { id: 'quotations', label: 'Quotations', icon: FileText },
  { id: 'brand-comparison', label: 'Brand Comparison', icon: GitCompareArrows },
  { id: 'historical-comparison', label: 'Historical Rates', icon: History },
  { id: 'universal-catalog', label: 'Universal Catalog (UPC)', icon: Layers },
  { id: 'brands', label: 'Brands & Products', icon: Building },
  { id: 'shop-items', label: 'Shop Items (Hardware)', icon: Wrench },
  { id: 'pricelists', label: 'Price Lists & Excel', icon: FileSpreadsheet },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings & Admin', icon: Settings },
];

const PLUMBER_NAV_ITEMS: Array<{
  id: 'dashboard' | 'rewards' | 'membership' | 'referrals';
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Personal Dashboard', icon: LayoutDashboard },
  { id: 'rewards', label: 'Reward Milestones', icon: Gift },
  { id: 'membership', label: 'Membership Levels', icon: Crown },
  { id: 'referrals', label: 'My Referrals & Points', icon: ReceiptText },
];

export default function App() {
  const { user, checkingAuth, company } = useAppStore();
  const [page, setPage] = useState<string>('dashboard');
  const [plumberSection, setPlumberSection] = useState<'dashboard' | 'rewards' | 'membership' | 'referrals'>('dashboard');
  const [compareQuotationId, setCompareQuotationId] = useState<number | null>(null);
  const [autoOpenScanner, setAutoOpenScanner] = useState(false);
  const [pendingSlipImport, setPendingSlipImport] = useState<{
    target: 'billing' | 'quotations';
    brandId: number;
    items: LineItemDraft[];
  } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pwdForm, setPwdForm] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [pwdErr, setPwdErr] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  async function handleChangePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPwdErr('');
    setPwdSuccess('');
    if (pwdForm.new_password.length < 6) {
      setPwdErr('New password must be at least 6 characters.');
      return;
    }
    if (pwdForm.new_password !== pwdForm.confirm_password) {
      setPwdErr('New password and confirmation do not match.');
      return;
    }
    setPwdBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; token?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: pwdForm.current_password,
          new_password: pwdForm.new_password,
        }),
      });
      if (HAS_EXTERNAL_API && res.token) {
        setToken(res.token);
      }
      setPwdSuccess('Password updated and previous sessions invalidated.');
      setPwdForm({ current_password: '', new_password: '', confirm_password: '' });
      setTimeout(() => {
        setShowPwdModal(false);
        setPwdSuccess('');
      }, 1200);
    } catch (err: any) {
      setPwdErr(err.message || 'Password update failed');
    } finally {
      setPwdBusy(false);
    }
  }

  async function loadCompany() {
    try {
      const res = await apiFetch<{ settings: typeof DEFAULT_COMPANY }>('/api/admin/settings');
      if (res.settings) appStore.setCompany(res.settings);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    apiFetch<{ authenticated: boolean; user: User | null }>('/api/auth/session')
      .then((res) => {
        if (res.authenticated && res.user) {
          appStore.setUser(res.user);
          return loadCompany();
        }
        setToken(null);
        appStore.setUser(null);
      })
      .catch(() => {
        setToken(null);
        appStore.setUser(null);
      })
      .finally(() => appStore.setCheckingAuth(false));
  }, []);

  function handleLogin(u: User) {
    appStore.setUser(u);
    loadCompany();
  }

  function handleLogout() {
    apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    appStore.resetAll();
    setPage('dashboard');
    setPlumberSection('dashboard');
  }

  function isNavAllowed(navId: string, curUser: User | null): boolean {
    if (!curUser) return false;
    if (curUser.role === 'Plumber') return false;
    if (curUser.role === 'Admin') return true;
    switch (navId) {
      case 'dashboard':
        return true;
      case 'supplier-accounts':
        return hasPermission(curUser, 'manage_suppliers');
      case 'loyalty':
        return hasPermission(curUser, 'manage_loyalty');
      case 'billing':
        return hasPermission(curUser, 'create_invoices');
      case 'quotations':
        return hasPermission(curUser, 'manage_quotations');
      case 'brand-comparison':
      case 'historical-comparison':
        return hasPermission(curUser, 'compare_rates');
      case 'universal-catalog':
        return hasAnyPermission(curUser, ['add_items', 'edit_items', 'delete_items', 'compare_rates']);
      case 'brands':
        return hasAnyPermission(curUser, ['add_items', 'edit_items', 'delete_items', 'import_pricelists']);
      case 'shop-items':
        return hasAnyPermission(curUser, ['add_items', 'edit_items', 'delete_items']);
      case 'pricelists':
        return hasPermission(curUser, 'import_pricelists');
      case 'customers':
        return hasPermission(curUser, 'manage_customers');
      case 'reports':
        return hasPermission(curUser, 'view_reports');
      case 'settings':
        return hasPermission(curUser, 'view_audit');
      default:
        return true;
    }
  }

  const visibleNavItems = NAV_ITEMS.filter((item) => isNavAllowed(item.id, user));

  useEffect(() => {
    if (user && !isNavAllowed(page, user)) {
      setPage(visibleNavItems[0]?.id || 'dashboard');
    }
  }, [user, page]);

  function navigateTo(nextPage: string) {
    if (!isNavAllowed(nextPage, user)) return;
    setPage(nextPage);
    setMobileMenuOpen(false);
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Initializing ALHRSH Billing &amp; Quotation System...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const sym = company.currency_symbol || 'Rs.';

  // ==================== DEDICATED PLUMBER PORTAL ====================
  if (user.role === 'Plumber') {
    return (
      <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-slate-50">
        {mobileMenuOpen && (
          <div className="fixed inset-0 bg-slate-900/50 z-40 lg:hidden no-print" onClick={() => setMobileMenuOpen(false)} />
        )}
        <aside
          className={`fixed lg:static inset-y-0 left-0 z-50 w-64 lg:h-screen lg:overflow-hidden bg-navy-900 text-white flex flex-col shrink-0 transition-transform duration-200 no-print ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img
                src="/logo.png"
                alt="ALHRSH Logo"
                className="w-9 h-9 rounded-lg object-contain border border-blue-400/30 bg-[#0b1f3a]"
              />
              <div>
                <div className="font-bold text-base tracking-tight leading-tight">ALHRSH</div>
                <div className="text-[11px] text-emerald-300 font-medium">Plumber Loyalty Portal</div>
              </div>
            </div>
            <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden text-slate-300 hover:text-white cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            {PLUMBER_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = plumberSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setPlumberSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                    active ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-white/10">
            <div className="mb-3">
              <div className="text-xs font-semibold text-white truncate">{user.full_name}</div>
              <div className="text-[11px] text-emerald-300 font-mono">
                {user.plumber?.plumber_code || 'Plumber Member'}
              </div>
            </div>
            <div className="space-y-1.5">
              <button
                onClick={() => {
                  setPwdErr('');
                  setPwdSuccess('');
                  setShowPwdModal(true);
                }}
                className="w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-slate-200 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Change Password
              </button>
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-slate-200 py-2 rounded-lg text-xs font-medium transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0 lg:h-screen lg:overflow-hidden">
          <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between shrink-0 no-print">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="text-sm font-semibold text-navy-900 truncate">
                {company.company_name} — Plumber Portal
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {user.plumber?.plumber_code && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono font-semibold">
                  {user.plumber.plumber_code}
                </span>
              )}
            </div>
          </header>

          <main className="flex-1 min-w-0 lg:overflow-y-auto p-4 sm:p-6">
            <div className="max-w-[1400px] w-full mx-auto">
              <Suspense fallback={PageLoader}>
                <PlumberPortalPage
                  activeSection={plumberSection}
                  currencySymbol={sym}
                  onNavigateSection={setPlumberSection}
                />
              </Suspense>
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-slate-50">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-40 lg:hidden no-print" onClick={() => setMobileMenuOpen(false)} />
      )}

      {/* Navy Sidebar (Fixed on Desktop) */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 lg:h-screen lg:overflow-hidden bg-navy-900 text-white flex flex-col shrink-0 transition-transform duration-200 no-print ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="ALHRSH Logo"
              className="w-9 h-9 rounded-lg object-contain border border-blue-400/30 bg-[#0b1f3a]"
            />
            <div>
              <div className="font-bold text-base tracking-tight leading-tight">ALHRSH</div>
              <div className="text-[11px] text-blue-200">Billing &amp; Quotation</div>
            </div>
          </div>
          <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden text-slate-300 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                  active ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="mb-3">
            <div className="text-xs font-semibold text-white truncate">{user.full_name}</div>
            <div className="text-[11px] text-blue-200">{user.role}</div>
          </div>
          <div className="space-y-1.5">
            <button
              onClick={() => {
                setPwdErr('');
                setPwdSuccess('');
                setShowPwdModal(true);
              }}
              className="w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-slate-200 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Change Password
            </button>
            <button
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-slate-200 py-2 rounded-lg text-xs font-medium transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content (Scrollable Right Pane) */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-screen lg:overflow-hidden">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between shrink-0 no-print">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold text-navy-900 truncate">{company.company_name}</span>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="hidden sm:inline px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-medium">
              {user.role}
            </span>
          </div>
        </header>

        <main className="flex-1 min-w-0 lg:overflow-y-auto p-4 sm:p-6">
          <div className="max-w-[1500px] w-full mx-auto">
          <Suspense fallback={PageLoader}>
          {page === 'dashboard' && (
            <DashboardPage
              user={user}
              currencySymbol={sym}
              onNavigate={navigateTo}
              onOpenScanner={
                hasAnyPermission(user, ['create_invoices', 'manage_quotations'])
                  ? () => {
                      setAutoOpenScanner(true);
                      navigateTo('billing');
                    }
                  : undefined
              }
            />
          )}
          {page === 'billing' && (
            <BillingPage
              user={user}
              company={company}
              autoOpenScanner={autoOpenScanner}
              onScannerAutoOpened={() => setAutoOpenScanner(false)}
              pendingSlipImport={pendingSlipImport?.target === 'billing' ? pendingSlipImport : null}
              onSlipImportConsumed={() => setPendingSlipImport(null)}
              onSendSlipToQuotation={(brandId, items) => {
                setPendingSlipImport({ target: 'quotations', brandId, items });
                navigateTo('quotations');
              }}
            />
          )}
          {page === 'quotations' && (
            <QuotationsPage
              user={user}
              company={company}
              pendingSlipImport={pendingSlipImport?.target === 'quotations' ? pendingSlipImport : null}
              onSlipImportConsumed={() => setPendingSlipImport(null)}
              onSendSlipToBilling={(brandId, items) => {
                setPendingSlipImport({ target: 'billing', brandId, items });
                navigateTo('billing');
              }}
              onCompareBrand={(qId) => {
                setCompareQuotationId(qId);
                navigateTo('brand-comparison');
              }}
              onCompareHistory={(qId) => {
                setCompareQuotationId(qId);
                navigateTo('historical-comparison');
              }}
              onGoToBilling={() => navigateTo('billing')}
            />
          )}
          {page === 'brand-comparison' && (
            <BrandComparisonPage
              initialQuotationId={compareQuotationId}
              currencySymbol={sym}
              onQuotationSaved={() => {}}
            />
          )}
          {page === 'historical-comparison' && (
            <HistoricalComparisonPage initialQuotationId={compareQuotationId} currencySymbol={sym} />
          )}
          {page === 'universal-catalog' && <UniversalCatalogPage user={user} currencySymbol={sym} />}
          {page === 'brands' && <BrandsPage user={user} currencySymbol={sym} />}
          {page === 'shop-items' && <ShopItemsPage user={user} currencySymbol={sym} />}
          {page === 'pricelists' && <PriceListsPage user={user} currencySymbol={sym} />}
          {page === 'customers' && <CustomersPage user={user} currencySymbol={sym} />}
          {page === 'loyalty' && <LoyaltyAdminPage currencySymbol={sym} />}
          {page === 'supplier-accounts' && <SupplierAccountPage company={company} />}
          {page === 'reports' && <ReportsPage company={company} />}
          {page === 'settings' && <SettingsPage user={user} company={company} onCompanyUpdated={loadCompany} />}
          </Suspense>
          </div>
        </main>
      </div>

      {showPwdModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-navy-900 text-white flex justify-between items-center">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <KeyRound className="w-4 h-4" /> Change Password
              </h3>
              <button onClick={() => setShowPwdModal(false)} className="text-slate-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
            <form onSubmit={handleChangePasswordSubmit} className="p-5 space-y-3.5">
              {pwdErr && <div className="text-xs bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg">{pwdErr}</div>}
              {pwdSuccess && <div className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-2 rounded-lg">{pwdSuccess}</div>}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
                <input
                  type="password"
                  required
                  value={pwdForm.current_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, current_password: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 6 chars)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwdForm.new_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, new_password: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwdForm.confirm_password}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirm_password: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowPwdModal(false)} className="px-4 py-2 text-xs border rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={pwdBusy} className="px-4 py-2 text-xs bg-navy-800 hover:bg-navy-900 text-white rounded-lg font-medium cursor-pointer disabled:opacity-60">
                  {pwdBusy ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
