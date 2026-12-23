import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  LayoutDashboard,
  ClipboardPlus,
  UtensilsCrossed,
  BarChart3,
  History,
  LogOut,
  Leaf,
  Loader2,
} from 'lucide-react';
import type {
  AppView,
  DailySale,
  Language,
  Product,
  SaleLineItem,
} from '@/src/types';
import {
  auth,
  extractFriendlyErrorMessage,
  googleProvider,
  testConnection,
} from '@/src/lib/firebase';
import {
  checkIsAuthorizedAdmin,
  ensureInitialMenuSeeded,
  fetchDailySales,
  fetchLineItemsInRange,
  fetchProducts,
} from '@/src/lib/salesService';
import { getDhakaToday, getMonthRange } from '@/src/lib/dates';
import { useTranslations } from '@/src/lib/i18n';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { AuthGate } from '@/src/components/AuthGate';
import { Toast, type ToastMessage } from '@/src/components/Toast';
import { PWAInstallButton } from '@/src/components/PWAInstallButton';
import { OfflineIndicator } from '@/src/components/OfflineIndicator';
import { DashboardView } from '@/src/components/DashboardView';
import { DailyEntryView } from '@/src/components/DailyEntryView';
import { ProductsView } from '@/src/components/ProductsView';
import { ReportsView } from '@/src/components/ReportsView';
import { HistoryView } from '@/src/components/HistoryView';

const LANG_STORAGE_KEY = 'deshi_aura_lang';

function AppShell() {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });
  const t = useTranslations(lang);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [view, setView] = useState<AppView>('dashboard');
  const [entryDate, setEntryDate] = useState<string>(getDhakaToday());

  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<DailySale[]>([]);
  const [currentMonthItems, setCurrentMonthItems] = useState<SaleLineItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), type, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4000);
  }, []);

  const toggleLanguage = useCallback(() => {
    setLang((prev) => {
      const next: Language = prev === 'en' ? 'bn' : 'en';
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  // Validate Firestore connectivity once on boot
  useEffect(() => {
    testConnection();
  }, []);

  // Subscribe to Firebase Auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (!nextUser) {
        setIsAdmin(false);
        setProducts([]);
        setSales([]);
        setCurrentMonthItems([]);
        setAuthReady(true);
        return;
      }

      setCheckingAdmin(true);
      try {
        const authorized = await checkIsAuthorizedAdmin(
          nextUser.uid,
          nextUser.email,
          nextUser.emailVerified,
        );
        setIsAdmin(authorized);
      } catch (err) {
        setIsAdmin(false);
        setAuthError(extractFriendlyErrorMessage(err, t.errorGeneric));
      } finally {
        setCheckingAdmin(false);
        setAuthReady(true);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    try {
      await ensureInitialMenuSeeded();
      const today = getDhakaToday();
      const [y, m] = today.split('-').map(Number);
      const curMonth = getMonthRange(y, m);

      const [loadedProducts, loadedSales, loadedMonthItems] = await Promise.all([
        fetchProducts(),
        fetchDailySales(400),
        fetchLineItemsInRange(curMonth.start, curMonth.end, 1500),
      ]);

      setProducts(loadedProducts);
      setSales(loadedSales);
      setCurrentMonthItems(loadedMonthItems);
    } catch (err) {
      notify('error', extractFriendlyErrorMessage(err, t.errorLoad));
    } finally {
      setLoadingData(false);
    }
  }, [notify, t.errorLoad]);

  const refreshProducts = useCallback(async () => {
    const loaded = await fetchProducts();
    setProducts(loaded);
  }, []);

  const refreshMonthItemsAndSales = useCallback(async () => {
    const today = getDhakaToday();
    const [y, m] = today.split('-').map(Number);
    const curMonth = getMonthRange(y, m);
    const [loadedSales, loadedMonthItems] = await Promise.all([
      fetchDailySales(400),
      fetchLineItemsInRange(curMonth.start, curMonth.end, 1500),
    ]);
    setSales(loadedSales);
    setCurrentMonthItems(loadedMonthItems);
  }, []);

  // Load Firestore data only after auth is ready & admin verified
  useEffect(() => {
    if (authReady && user && isAdmin) {
      loadWorkspaceData();
    }
  }, [authReady, user, isAdmin, loadWorkspaceData]);

  async function handleSignIn() {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user') {
        setAuthError(extractFriendlyErrorMessage(err, t.errorGeneric));
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      await signOut(auth);
      setView('dashboard');
    } catch (err) {
      notify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    }
  }

  function handleGoToEntry(dateKey?: string) {
    if (dateKey) setEntryDate(dateKey);
    setView('entry');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSaleSaved(summary: DailySale, items: SaleLineItem[]) {
    setSales((prev) => {
      const next = prev.filter((s) => s.dateKey !== summary.dateKey);
      next.push(summary);
      return next.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    });
    const today = getDhakaToday();
    if (summary.dateKey.slice(0, 7) === today.slice(0, 7)) {
      setCurrentMonthItems((prev) => [
        ...prev.filter((i) => i.dateKey !== summary.dateKey),
        ...items,
      ]);
    }
  }

  function handleSaleDeleted(dateKey: string) {
    setSales((prev) => prev.filter((s) => s.dateKey !== dateKey));
    setCurrentMonthItems((prev) => prev.filter((i) => i.dateKey !== dateKey));
  }

  if (!authReady || checkingAdmin) {
    return (
      <div className="min-h-screen bg-[#F9F7F2] flex flex-col items-center justify-center gap-3 text-[#143D2B]">
        <Loader2 className="w-7 h-7 animate-spin" />
        <p className="text-sm font-medium text-[#56655D]">{t.loadingWorkspace}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        mode="signin"
        lang={lang}
        onToggleLang={toggleLanguage}
        authError={authError}
        busy={authBusy}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!isAdmin) {
    return (
      <AuthGate
        mode="unauthorized"
        lang={lang}
        onToggleLang={toggleLanguage}
        userEmail={user.email}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />
    );
  }

  const navItems: Array<{
    id: AppView;
    label: string;
    shortLabel: string;
    icon: typeof LayoutDashboard;
  }> = [
    { id: 'dashboard', label: t.navDashboard, shortLabel: t.navDashboard, icon: LayoutDashboard },
    { id: 'entry', label: t.navEntry, shortLabel: lang === 'bn' ? 'বিক্রয়' : 'Sales', icon: ClipboardPlus },
    { id: 'products', label: t.navProducts, shortLabel: lang === 'bn' ? 'পণ্য' : 'Menu', icon: UtensilsCrossed },
    { id: 'reports', label: t.navReports, shortLabel: t.navReports, icon: BarChart3 },
    { id: 'history', label: t.navHistory, shortLabel: lang === 'bn' ? 'ইতিহাস' : 'History', icon: History },
  ];

  return (
    <div className="min-h-screen bg-[#F9F7F2] text-[#1E2B24] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-[#E6E0D4] lg:fixed lg:inset-y-0 lg:left-0 z-30 no-print">
        <div className="px-6 py-5 border-b border-[#EFEAE0] flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#143D2B] text-white flex items-center justify-center shrink-0">
            <Leaf className="w-5 h-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-[#143D2B] whitespace-nowrap">
            {t.brand}
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  if (item.id === 'dashboard' || item.id === 'history') {
                    refreshMonthItemsAndSales().catch(() => {});
                  }
                  window.scrollTo({ top: 0 });
                }}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#143D2B] text-white'
                    : 'text-[#56655D] hover:bg-[#F9F7F2] hover:text-[#143D2B]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#EFEAE0] space-y-3">
          <PWAInstallButton lang={lang} variant="sidebar" />
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs text-[#56655D] truncate">{t.language}</span>
            <button
              type="button"
              onClick={toggleLanguage}
              className="px-3 py-1.5 rounded-lg border border-[#E6E0D4] bg-[#F9F7F2] text-xs font-semibold text-[#143D2B] hover:bg-[#EBF2EE] transition-colors cursor-pointer whitespace-nowrap"
            >
              {lang === 'en' ? 'বাংলা' : 'EN'}
            </button>
          </div>
          <div className="px-1">
            <p className="text-xs font-medium text-[#1E2B24] truncate">
              {user.displayName || 'Admin'}
            </p>
            <p className="text-[11px] text-[#56655D] truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#E6E0D4] text-xs font-semibold text-[#56655D] hover:text-red-700 hover:border-red-200 hover:bg-red-50/50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t.signOut}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Sticky Header (52px high) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-[#E6E0D4] px-4 flex items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#143D2B] text-white flex items-center justify-center shrink-0">
            <Leaf className="w-4 h-4" />
          </div>
          <span className="font-display text-base font-bold text-[#143D2B] truncate whitespace-nowrap">
            {t.brand}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton lang={lang} variant="compact" />
          <button
            type="button"
            onClick={toggleLanguage}
            className="min-h-[36px] px-2.5 rounded-lg border border-[#E6E0D4] bg-[#F9F7F2] text-xs font-semibold text-[#143D2B] cursor-pointer whitespace-nowrap"
          >
            {lang === 'en' ? 'বাংলা' : 'EN'}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label={t.signOut}
            className="w-9 h-9 rounded-lg border border-[#E6E0D4] text-[#56655D] flex items-center justify-center cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-64 pb-24 lg:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-7">
          {view === 'dashboard' && (
            <DashboardView
              lang={lang}
              sales={sales}
              currentMonthItems={currentMonthItems}
              loading={loadingData}
              onGoToEntry={handleGoToEntry}
              onGoToHistory={() => setView('history')}
              onGoToReports={() => setView('reports')}
            />
          )}

          {view === 'entry' && (
            <DailyEntryView
              lang={lang}
              products={products}
              selectedDate={entryDate}
              onChangeDate={setEntryDate}
              onSaved={handleSaleSaved}
              onNotify={notify}
              onGoToProducts={() => setView('products')}
            />
          )}

          {view === 'products' && (
            <ProductsView
              lang={lang}
              products={products}
              loading={loadingData}
              onRefresh={refreshProducts}
              onNotify={notify}
            />
          )}

          {view === 'reports' && (
            <ReportsView
              lang={lang}
              sales={sales}
              onNotify={notify}
            />
          )}

          {view === 'history' && (
            <HistoryView
              lang={lang}
              sales={sales}
              products={products}
              loading={loadingData}
              onEditDate={handleGoToEntry}
              onDeleted={handleSaleDeleted}
              onNotify={notify}
            />
          )}
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation (62px high) */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E6E0D4] pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-[62px] items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  window.scrollTo({ top: 0 });
                }}
                className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active ? 'text-[#143D2B]' : 'text-[#7A8780]'
                }`}
              >
                <Icon
                  className={`w-5 h-5 ${active ? 'text-[#D96B27]' : ''}`}
                  strokeWidth={active ? 2.4 : 1.9}
                />
                <span className={`text-[10px] leading-tight truncate max-w-[68px] ${active ? 'font-bold text-[#143D2B]' : 'font-medium'}`}>
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator lang={lang} />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
