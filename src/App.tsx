import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  ClipboardPlus,
  ExternalLink,
  History,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  MoreHorizontal,
  Receipt,
  RefreshCw,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  isSuperAdminPartner,
  type ActivePartnerSession,
  type AppView,
  type ApprovalRequest,
  type DailySale,
  type ExpenseRecord,
  type Language,
  type PartnerDrawing,
  type PartnerProfile,
  type PosOrder,
  type Product,
  type SaleLineItem,
} from '@/src/types';
import {
  FIREBASE_AUTH_PROVIDERS_URL,
  auth,
  ensurePartnerCloudSession,
  extractFriendlyErrorMessage,
  googleProvider,
  testConnection,
  type PartnerCloudSessionResult,
} from '@/src/lib/firebase';
import {
  checkIsAuthorizedAdmin,
  ensureInitialWorkspaceSeeded,
  getDefaultSeedPartners,
  subscribeToApprovalRequests,
  subscribeToDailySales,
  subscribeToDrawings,
  subscribeToExpenses,
  subscribeToLineItemsInRange,
  subscribeToOrders,
  subscribeToPartners,
  subscribeToProducts,
} from '@/src/lib/salesService';
import { getOfflineAuthHint, setOfflineAuthHint } from '@/src/lib/offlineCache';
import { getDhakaToday, getMonthRange } from '@/src/lib/dates';
import { useTranslations } from '@/src/lib/i18n';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { PartnerLoginGate } from '@/src/components/PartnerLoginGate';
import { Toast, type ToastMessage } from '@/src/components/Toast';
import { PWAInstallButton } from '@/src/components/PWAInstallButton';
import { OfflineIndicator } from '@/src/components/OfflineIndicator';
import { GlassIcon, type GlassIconTone } from '@/src/components/GlassIcon';
import { BrandLogo } from '@/src/components/BrandLogo';
import { DashboardView } from '@/src/components/DashboardView';
import { DailyEntryView } from '@/src/components/DailyEntryView';
import { ExpensesView } from '@/src/components/ExpensesView';
import { ProductsView } from '@/src/components/ProductsView';
import { ReportsView } from '@/src/components/ReportsView';
import { HistoryView } from '@/src/components/HistoryView';
import { PartnersView } from '@/src/components/PartnersView';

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

  // Active partner session kept strictly in React memory (never localStorage)
  const [activePartner, setActivePartner] = useState<ActivePartnerSession | null>(null);

  const [view, setView] = useState<AppView>('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);
  const [entryDate, setEntryDate] = useState<string>(getDhakaToday());

  const [partners, setPartners] = useState<PartnerProfile[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<DailySale[]>([]);
  const [orders, setOrders] = useState<PosOrder[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [drawings, setDrawings] = useState<PartnerDrawing[]>([]);
  const [approvalRequests, setApprovalRequests] = useState<ApprovalRequest[]>([]);
  const [currentMonthItems, setCurrentMonthItems] = useState<SaleLineItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<
    'connecting' | 'connected' | 'provider_blocked' | 'error' | 'offline'
  >('connecting');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [retryingCloud, setRetryingCloud] = useState(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const attemptedPartnerSessionRef = useRef(false);
  const explicitDisconnectRef = useRef(false);
  const seededOwnerUidRef = useRef<string | null>(null);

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

  const [offlineBypassEmail, setOfflineBypassEmail] = useState<string | null>(null);

  const applyCloudSessionResult = useCallback(
    (res: PartnerCloudSessionResult, showToast = false) => {
      if (res.connected) {
        setCloudStatus('connected');
        setCloudError(null);
      } else if (res.providerBlocked) {
        setCloudStatus('provider_blocked');
        const msg =
          lang === 'bn'
            ? 'সেন্ট্রাল ডাটাবেস সিঙ্কের জন্য Firebase Console-এ Anonymous Sign-In চালু করুন। চালু না হওয়া পর্যন্ত পার্টনারদের এন্ট্রি সেভ হবে না।'
            : 'Enable Anonymous Sign-In in Firebase Console so partner devices can sync live with the central database. Entries will not save until enabled.';
        setCloudError(msg);
        if (showToast) notify('error', msg);
      } else if (res.errorCode === 'offline') {
        setCloudStatus('offline');
        setCloudError(res.errorMessage);
      } else {
        setCloudStatus('error');
        setCloudError(res.errorMessage || t.errorLoad);
        if (showToast) notify('error', res.errorMessage || t.errorLoad);
      }
    },
    [lang, notify, t.errorLoad],
  );

  // Surface any rejected deferred/queued Firestore write immediately as an error toast
  useEffect(() => {
    const onWriteError = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      notify('error', extractFriendlyErrorMessage(detail, t.errorGeneric));
    };
    window.addEventListener('deshi-aura-write-error', onWriteError);
    return () => window.removeEventListener('deshi-aura-write-error', onWriteError);
  }, [notify, t.errorGeneric]);

  // Track online/offline transitions
  useEffect(() => {
    const handleOnline = () => {
      if (!auth.currentUser && !explicitDisconnectRef.current) {
        ensurePartnerCloudSession()
          .then((res) => applyCloudSessionResult(res, false))
          .catch(() => {});
      } else if (auth.currentUser) {
        setCloudStatus('connected');
        setCloudError(null);
      }
    };
    const handleOffline = () => {
      setCloudStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [applyCloudSessionResult]);

  // Validate Firestore connectivity once on boot
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      testConnection();
    }
  }, []);

  // Subscribe to Firebase Auth state changes (with direct partner login support)
  useEffect(() => {
    setPartners(getDefaultSeedPartners());

    const offlineHint = getOfflineAuthHint();
    if (typeof navigator !== 'undefined' && !navigator.onLine && offlineHint) {
      setOfflineBypassEmail(offlineHint.email);
      setIsAdmin(true);
      setCloudStatus('offline');
      setAuthReady(true);
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (!nextUser) {
        const hintNow = getOfflineAuthHint();
        if (typeof navigator !== 'undefined' && !navigator.onLine && hintNow) {
          setOfflineBypassEmail(hintNow.email);
          setIsAdmin(true);
          setCloudStatus('offline');
          setAuthReady(true);
          return;
        }
        setOfflineBypassEmail(null);
        setIsAdmin(false);
        setCheckingAdmin(false);
        setAuthReady(true);

        // On fresh partner phones without a Google session, try a silent anonymous cloud session
        // so live PIN/pattern hashes and real-time sync work automatically once enabled in Firebase.
        if (!attemptedPartnerSessionRef.current && !explicitDisconnectRef.current) {
          attemptedPartnerSessionRef.current = true;
          const res = await ensurePartnerCloudSession();
          applyCloudSessionResult(res, false);
        }
        return;
      }

      setOfflineBypassEmail(null);
      setCloudStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connected');
      setCloudError(null);

      // Partner device anonymous cloud session — never run admin check or show Google errors
      if (nextUser.isAnonymous) {
        setIsAdmin(false);
        setCheckingAdmin(false);
        setAuthReady(true);
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine && getOfflineAuthHint()) {
        setIsAdmin(true);
        setCheckingAdmin(false);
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
        if (authorized && nextUser.email) {
          setOfflineAuthHint(nextUser.email);
        } else {
          setOfflineAuthHint(null);
          if (!authorized) {
            setAuthError(
              lang === 'bn'
                ? 'এই Google অ্যাকাউন্টটি সুপার অ্যাডমিন হিসেবে অনুমোদিত নয়।'
                : 'This Google account is not authorized as Super Admin.',
            );
          }
        }
      } catch (err) {
        const hintErr = getOfflineAuthHint();
        if (typeof navigator !== 'undefined' && !navigator.onLine && hintErr) {
          setIsAdmin(true);
        } else {
          setIsAdmin(false);
          setAuthError(extractFriendlyErrorMessage(err, t.errorGeneric));
        }
      } finally {
        setCheckingAdmin(false);
        setAuthReady(true);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retryCloudConnection = useCallback(async () => {
    setRetryingCloud(true);
    try {
      explicitDisconnectRef.current = false;
      const res = await ensurePartnerCloudSession();
      applyCloudSessionResult(res, true);
      if (res.connected) {
        notify(
          'success',
          lang === 'bn'
            ? 'সেন্ট্রাল ডাটাবেসের সাথে সংযুক্ত হয়েছে!'
            : 'Connected to central database! Live sync active.',
        );
      }
    } finally {
      setRetryingCloud(false);
    }
  }, [applyCloudSessionResult, lang, notify]);

  // Seed initial catalog & 3 partner profiles once when verified Super Admin connects
  useEffect(() => {
    if (!authReady || !user || user.isAnonymous || !isAdmin) return;
    if (seededOwnerUidRef.current === user.uid) return;
    seededOwnerUidRef.current = user.uid;
    ensureInitialWorkspaceSeeded().catch((err) => {
      console.error('Initial workspace seed check failed:', err);
    });
  }, [authReady, user, isAdmin]);

  // Compute current Dhaka month range for live product-breakdown analytics
  const todayDhaka = getDhakaToday();
  const [curYear, curMonth] = todayDhaka.split('-').map(Number);
  const currentMonthRange = getMonthRange(curYear, curMonth);
  const currentMonthStart = currentMonthRange.start;
  const currentMonthEnd = currentMonthRange.end;

  // Single Shared Real-Time Central Database Listeners (all 3 users see exact same live state)
  useEffect(() => {
    if (!authReady || !user) return;

    setLoadingData(true);
    const loadedFlags = {
      products: false,
      sales: false,
      orders: false,
      expenses: false,
    };
    const markReady = (key: keyof typeof loadedFlags) => {
      loadedFlags[key] = true;
      if (loadedFlags.products && loadedFlags.sales && loadedFlags.orders && loadedFlags.expenses) {
        setLoadingData(false);
      }
    };

    const handleListenerError = (err: unknown) => {
      const msg = extractFriendlyErrorMessage(err, t.errorLoad);
      setCloudStatus('error');
      setCloudError(msg);
      setLoadingData(false);
    };

    const unsubs = [
      subscribeToPartners(
        (list) => {
          if (list.length > 0) setPartners(list);
        },
        handleListenerError,
      ),
      subscribeToProducts(
        (list) => {
          setProducts(list);
          markReady('products');
        },
        handleListenerError,
      ),
      subscribeToDailySales(
        (list) => {
          setSales(list);
          markReady('sales');
        },
        handleListenerError,
        400,
      ),
      subscribeToOrders(
        (list) => {
          setOrders(list);
          markReady('orders');
        },
        handleListenerError,
        1000,
      ),
      subscribeToExpenses(
        (list) => {
          setExpenses(list);
          markReady('expenses');
        },
        handleListenerError,
        1000,
      ),
      subscribeToDrawings(
        (list) => setDrawings(list),
        handleListenerError,
        500,
      ),
      subscribeToApprovalRequests(
        (list) => setApprovalRequests(list),
        handleListenerError,
        200,
      ),
      subscribeToLineItemsInRange(
        currentMonthStart,
        currentMonthEnd,
        (items) => setCurrentMonthItems(items),
        handleListenerError,
        1500,
      ),
    ];

    const fallbackTimer = window.setTimeout(() => setLoadingData(false), 3500);

    return () => {
      window.clearTimeout(fallbackTimer);
      for (const unsub of unsubs) unsub();
    };
  }, [authReady, user, currentMonthStart, currentMonthEnd, t.errorLoad]);

  // Real-time listeners already keep state continuously fresh; keep no-op callbacks for child props
  const noopAsync = useCallback(async () => {}, []);
  const refreshPartners = noopAsync;
  const refreshProducts = noopAsync;
  const refreshExpensesAndDrawings = noopAsync;
  const refreshApprovals = noopAsync;
  const refreshAllMetrics = noopAsync;

  async function handleSignIn() {
    setAuthBusy(true);
    setAuthError(null);
    explicitDisconnectRef.current = false;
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
      explicitDisconnectRef.current = true;
      seededOwnerUidRef.current = null;
      setOfflineAuthHint(null);
      setOfflineBypassEmail(null);
      setIsAdmin(false);
      setActivePartner(null);
      setMoreOpen(false);
      setAuthError(null);
      setSales([]);
      setOrders([]);
      setExpenses([]);
      setDrawings([]);
      setApprovalRequests([]);
      setCurrentMonthItems([]);
      setPartners(getDefaultSeedPartners());
      setProducts([]);
      await signOut(auth);
      setView('dashboard');
    } catch (err) {
      notify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    }
  }

  function handlePartnerUnlock(session: ActivePartnerSession) {
    setActivePartner(session);
    if (!isSuperAdminPartner(session)) {
      const current = auth.currentUser;
      const isCurrentVerifiedOwner =
        Boolean(current?.email) &&
        current!.email!.trim().toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase() &&
        isAdmin;
      const isUnauthorizedGoogle =
        Boolean(current) && !current!.isAnonymous && !isCurrentVerifiedOwner;
      if (!current || isUnauthorizedGoogle) {
        explicitDisconnectRef.current = false;
        const switchPromise = isUnauthorizedGoogle
          ? signOut(auth).then(() => ensurePartnerCloudSession())
          : ensurePartnerCloudSession();
        switchPromise
          .then((res) => applyCloudSessionResult(res, true))
          .catch((err) => {
            notify('error', extractFriendlyErrorMessage(err, t.errorLoad));
          });
      }
    }
  }

  function handleLockApp() {
    setActivePartner(null);
    setMoreOpen(false);
    setView('dashboard');
  }

  function handleNavigate(nextView: AppView) {
    setView(nextView);
    setMoreOpen(false);
    window.scrollTo({ top: 0 });
  }

  function handleGoToEntry(dateKey?: string) {
    if (dateKey) setEntryDate(dateKey);
    setView('entry');
    setMoreOpen(false);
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

  function handleOrderCreated(order: PosOrder, summary: DailySale, items: SaleLineItem[]) {
    setOrders((prev) =>
      [order, ...prev.filter((o) => o.id !== order.id)].sort(
        (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0),
      ),
    );
    handleSaleSaved(summary, items);
  }

  function handleOrderDeleted(orderId: string, summary: DailySale | null, items: SaleLineItem[]) {
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    if (summary) {
      handleSaleSaved(summary, items);
    }
  }

  if (!authReady || checkingAdmin) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-[#143D2B]">
        <Loader2 className="w-7 h-7 animate-spin" />
        <p className="text-sm font-medium text-[#52645A]">{t.loadingWorkspace}</p>
      </div>
    );
  }

  const connectedEmail = user && !user.isAnonymous ? user.email : offlineBypassEmail;
  const isGoogleSuperAdminVerified =
    Boolean(connectedEmail) &&
    connectedEmail?.trim().toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase() &&
    isAdmin;

  if (!activePartner) {
    return (
      <PartnerLoginGate
        lang={lang}
        partners={partners.length > 0 ? partners : getDefaultSeedPartners()}
        loading={false}
        googleEmail={connectedEmail}
        isGoogleSuperAdminVerified={isGoogleSuperAdminVerified}
        googleBusy={authBusy}
        googleError={authError}
        onToggleLang={toggleLanguage}
        onGoogleSignIn={handleSignIn}
        onDisconnectGoogle={handleSignOut}
        onUnlock={handlePartnerUnlock}
      />
    );
  }

  const isOwner = isSuperAdminPartner(activePartner) && isGoogleSuperAdminVerified;
  const pendingApprovalCount = isOwner
    ? approvalRequests.filter((r) => r.status === 'pending').length
    : 0;

  const sidebarItems: Array<{
    id: AppView;
    label: string;
    icon: typeof LayoutDashboard;
    tone: GlassIconTone;
  }> = [
    { id: 'dashboard', label: t.navDashboard, icon: LayoutDashboard, tone: 'forest' },
    { id: 'entry', label: t.navEntry, icon: ClipboardPlus, tone: 'orange' },
    { id: 'expenses', label: t.navExpenses, icon: Receipt, tone: 'crimson' },
    { id: 'products', label: t.navProducts, icon: UtensilsCrossed, tone: 'emerald' },
    { id: 'reports', label: t.navReports, icon: BarChart3, tone: 'sky' },
    { id: 'history', label: t.navHistory, icon: History, tone: 'amber' },
    { id: 'partners', label: t.navPartners, icon: Users, tone: 'violet' },
  ];

  const mobileMainTabs: Array<{
    id: AppView;
    shortLabel: string;
    icon: typeof LayoutDashboard;
  }> = [
    { id: 'dashboard', shortLabel: lang === 'bn' ? 'হোম' : 'Home', icon: LayoutDashboard },
    { id: 'entry', shortLabel: lang === 'bn' ? 'বিক্রয়' : 'Sales', icon: ClipboardPlus },
    { id: 'expenses', shortLabel: lang === 'bn' ? 'খরচ' : 'Expenses', icon: Receipt },
    { id: 'reports', shortLabel: lang === 'bn' ? 'রিপোর্ট' : 'Reports', icon: BarChart3 },
  ];

  const moreActive = view === 'products' || view === 'history' || view === 'partners';

  return (
    <div className="app-shell-print-hide min-h-screen text-[#1A2921] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 glass-sidebar lg:fixed lg:inset-y-0 lg:left-0 z-30 no-print">
        <div className="px-6 py-5 border-b border-[#143D2B]/8 flex items-center gap-3">
          <BrandLogo size="md" />
          <span className="font-display text-lg font-bold tracking-tight text-[#143D2B] whitespace-nowrap">
            {t.brand}
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
          {sidebarItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full min-h-[46px] px-3 py-2 rounded-2xl flex items-center gap-3 text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'btn-3d-forest text-white'
                    : 'text-[#52645A] hover:bg-white/60 hover:text-[#143D2B]'
                }`}
              >
                <GlassIcon
                  icon={item.icon}
                  tone={active ? 'frost' : item.tone}
                  size="xs"
                />
                <span className="flex-1 text-left truncate">{item.label}</span>
                {item.id === 'partners' && pendingApprovalCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#D96B27] text-white text-[11px] font-bold">
                    {pendingApprovalCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#143D2B]/8 space-y-2.5">
          <PWAInstallButton lang={lang} variant="sidebar" />

          <div className="rounded-2xl bg-white/65 border border-white/85 px-3.5 py-2.5 shadow-xs">
            <p className="text-xs font-bold text-[#143D2B] truncate">
              {activePartner.displayName}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleLockApp}
              className="flex-1 min-h-[38px] px-2.5 rounded-xl btn-3d-forest text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'লক করুন' : 'Lock'}</span>
            </button>
            <button
              type="button"
              onClick={toggleLanguage}
              className="min-h-[38px] px-3 rounded-xl bg-white/75 border border-white/85 shadow-xs text-xs font-semibold text-[#143D2B] hover:bg-white cursor-pointer whitespace-nowrap"
            >
              {lang === 'en' ? 'বাংলা' : 'EN'}
            </button>
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full min-h-[34px] px-2 rounded-xl text-[11px] font-medium text-[#6B7B72] hover:text-red-700 hover:bg-red-50/60 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span>{t.signOut}</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Compact Sticky Header */}
      <header className="lg:hidden sticky top-0 z-30 h-[56px] glass-bar border-b px-4 flex items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size="xs" />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-[#143D2B] truncate leading-tight">
              {t.brand}
            </p>
            <p className="text-[10px] text-[#52645A] truncate leading-none">
              {activePartner.displayName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton lang={lang} variant="compact" />
          <button
            type="button"
            onClick={toggleLanguage}
            className="min-h-[34px] px-2.5 rounded-xl bg-white/75 border border-white/85 shadow-xs text-xs font-semibold text-[#143D2B] cursor-pointer whitespace-nowrap"
          >
            {lang === 'en' ? 'বাংলা' : 'EN'}
          </button>
          <button
            type="button"
            onClick={handleLockApp}
            aria-label={t.lockApp}
            className="w-9 h-9 rounded-xl bg-white/75 border border-white/85 shadow-xs text-[#143D2B] flex items-center justify-center cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-64 pb-24 lg:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-7 space-y-5">
          {(cloudStatus === 'provider_blocked' || cloudStatus === 'error') && (
            <section
              role="alert"
              className="rounded-3xl border border-red-200 bg-red-50/95 backdrop-blur-md p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-red-900">
                    {lang === 'bn'
                      ? 'সেন্ট্রাল ডাটাবেস সংযোগ বিচ্ছিন্ন — এন্ট্রি সেভ হবে না'
                      : 'Central Database Disconnected — Entries Will Not Save'}
                  </p>
                  <p className="text-xs text-red-800 leading-relaxed max-w-2xl">
                    {cloudError ||
                      (lang === 'bn'
                        ? 'সব ৩ জন ব্যবহারকারীর লাইভ সিঙ্ক চালু রাখতে Firebase Console-এ Anonymous Sign-In চালু করুন।'
                        : 'Enable Anonymous Sign-In in Firebase Console so partner devices sync live with the central database.')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {cloudStatus === 'provider_blocked' && (
                  <a
                    href={FIREBASE_AUTH_PROVIDERS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[38px] px-3.5 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-900 hover:bg-red-100/60 inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'Firebase চালু করুন' : 'Open Firebase Console'}</span>
                  </a>
                )}
                <button
                  type="button"
                  disabled={retryingCloud}
                  onClick={retryCloudConnection}
                  className="min-h-[38px] px-3.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retryingCloud ? 'animate-spin' : ''}`} />
                  <span>{lang === 'bn' ? 'পুনরায় চেষ্টা' : 'Retry Sync'}</span>
                </button>
              </div>
            </section>
          )}

          {view === 'dashboard' && (
            <DashboardView
              lang={lang}
              sales={sales}
              orders={orders}
              expenses={expenses}
              drawings={drawings}
              currentMonthItems={currentMonthItems}
              loading={loadingData}
              onGoToEntry={handleGoToEntry}
              onGoToExpenses={() => handleNavigate('expenses')}
              onGoToHistory={() => handleNavigate('history')}
              onGoToReports={() => handleNavigate('reports')}
            />
          )}

          {view === 'entry' && (
            <DailyEntryView
              lang={lang}
              activePartner={activePartner}
              products={products}
              expenses={expenses}
              orders={orders}
              selectedDate={entryDate}
              onChangeDate={setEntryDate}
              onSaved={handleSaleSaved}
              onSaleDeleted={handleSaleDeleted}
              onOrderCreated={handleOrderCreated}
              onOrderDeleted={handleOrderDeleted}
              onNotify={notify}
              onGoToProducts={() => handleNavigate('products')}
            />
          )}

          {view === 'expenses' && (
            <ExpensesView
              lang={lang}
              activePartner={activePartner}
              partners={partners}
              sales={sales}
              expenses={expenses}
              drawings={drawings}
              loading={loadingData}
              onRefresh={refreshExpensesAndDrawings}
              onNotify={notify}
            />
          )}

          {view === 'products' && (
            <ProductsView
              lang={lang}
              isOwner={isOwner}
              activePartner={activePartner}
              products={products}
              loading={loadingData}
              onRefresh={refreshProducts}
              onRefreshApprovals={refreshApprovals}
              onNotify={notify}
            />
          )}

          {view === 'reports' && (
            <ReportsView
              lang={lang}
              sales={sales}
              expenses={expenses}
              drawings={drawings}
              onNotify={notify}
            />
          )}

          {view === 'history' && (
            <HistoryView
              lang={lang}
              isOwner={isOwner}
              activePartner={activePartner}
              sales={sales}
              orders={orders}
              expenses={expenses}
              products={products}
              loading={loadingData}
              onEditDate={handleGoToEntry}
              onDeleted={handleSaleDeleted}
              onOrderDeleted={handleOrderDeleted}
              onNotify={notify}
            />
          )}

          {view === 'partners' && (
            <PartnersView
              lang={lang}
              activePartner={activePartner}
              partners={partners}
              drawings={drawings}
              approvalRequests={approvalRequests}
              onRefreshPartners={refreshPartners}
              onRefreshProducts={refreshProducts}
              onRefreshApprovals={refreshApprovals}
              onLockApp={handleLockApp}
              onNotify={notify}
            />
          )}
        </div>
      </main>

      {/* Mobile More Bottom Sheet */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-[#0E2419]/35 backdrop-blur-md flex items-end no-print"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full glass-card rounded-t-3xl p-5 pb-8 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[#143D2B]/10">
              <p className="text-sm font-bold text-[#143D2B]">{activePartner.displayName}</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="w-9 h-9 rounded-xl bg-white/70 border border-white/85 text-[#52645A] flex items-center justify-center cursor-pointer"
                aria-label={t.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {(
                [
                  { id: 'products' as AppView, label: t.navProducts, icon: UtensilsCrossed, tone: 'emerald' as GlassIconTone },
                  { id: 'history' as AppView, label: t.navHistory, icon: History, tone: 'amber' as GlassIconTone },
                  { id: 'partners' as AppView, label: t.navPartners, icon: Users, tone: 'violet' as GlassIconTone },
                ] as const
              ).map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full min-h-[50px] px-3.5 rounded-2xl flex items-center gap-3 text-sm font-semibold cursor-pointer transition-all ${
                      active
                        ? 'btn-3d-forest text-white'
                        : 'bg-white/65 border border-white/85 text-[#1A2921] hover:bg-white'
                    }`}
                  >
                    <GlassIcon icon={item.icon} tone={active ? 'frost' : item.tone} size="xs" />
                    <span className="flex-1 text-left">{item.label}</span>
                    {item.id === 'partners' && pendingApprovalCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#D96B27] text-white text-[11px] font-bold">
                        {pendingApprovalCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className={`pt-2 border-t border-[#143D2B]/10 grid gap-2 ${isOwner ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                onClick={handleLockApp}
                className="min-h-[44px] px-3 rounded-2xl btn-3d-forest text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'অ্যাকাউন্ট বদল' : 'Switch Partner'}</span>
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="min-h-[44px] px-3 rounded-2xl bg-white/75 border border-white/85 text-red-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t.signOut}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 glass-bar border-t pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-[64px] items-center">
          {mobileMainTabs.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active ? 'text-[#143D2B]' : 'text-[#6B7B72]'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all ${
                    active ? 'btn-3d-orange text-white shadow-sm' : ''
                  }`}
                >
                  <Icon className="w-4.5 h-4.5" strokeWidth={active ? 2.4 : 1.9} />
                </span>
                <span
                  className={`text-[10px] leading-tight truncate max-w-[68px] ${
                    active ? 'font-bold text-[#143D2B]' : 'font-medium'
                  }`}
                >
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
              moreActive || moreOpen ? 'text-[#143D2B]' : 'text-[#6B7B72]'
            }`}
          >
            <span
              className={`relative w-8 h-8 rounded-xl flex items-center justify-center transition-all ${
                moreActive || moreOpen ? 'btn-3d-forest text-white shadow-sm' : ''
              }`}
            >
              <MoreHorizontal className="w-4.5 h-4.5" strokeWidth={moreActive || moreOpen ? 2.4 : 1.9} />
              {pendingApprovalCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#D96B27] ring-2 ring-white" />
              )}
            </span>
            <span
              className={`text-[10px] leading-tight ${
                moreActive || moreOpen ? 'font-bold text-[#143D2B]' : 'font-medium'
              }`}
            >
              {lang === 'bn' ? 'আরও' : 'More'}
            </span>
          </button>
        </div>
      </nav>

      <OfflineIndicator
        lang={lang}
        onSynced={() => {
          refreshAllMetrics().catch(() => {});
        }}
      />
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
