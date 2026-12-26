import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Grid3x3,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  getPartnerAuthMethods,
  isSuperAdminPartner,
  type ActivePartnerSession,
  type Language,
  type PartnerProfile,
} from '@/src/types';
import { formatPatternSecret, verifySecret } from '@/src/lib/crypto';
import { FIREBASE_AUTH_SETTINGS_URL } from '@/src/lib/firebase';
import { useTranslations } from '@/src/lib/i18n';
import { PatternLock } from './PatternLock';
import { PWAInstallButton } from './PWAInstallButton';
import { GlassIcon } from './GlassIcon';
import { BrandLogo } from './BrandLogo';

interface PartnerLoginGateProps {
  lang: Language;
  partners: PartnerProfile[];
  loading: boolean;
  googleEmail?: string | null;
  isGoogleSuperAdminVerified: boolean;
  googleBusy?: boolean;
  googleError?: string | null;
  onToggleLang: () => void;
  onGoogleSignIn: () => void;
  onDisconnectGoogle: () => void;
  onUnlock: (session: ActivePartnerSession) => void;
}

interface ThrottleRecord {
  attempts: number;
  cooldownUntil: number;
  lockouts: number;
}

const MAX_ATTEMPTS = 5;
const BASE_COOLDOWN_SECONDS = 30;
const THROTTLE_KEY = 'deshi_aura_unlock_throttle_v1';

function loadThrottleMap(): Record<string, ThrottleRecord> {
  try {
    const raw = window.sessionStorage.getItem(THROTTLE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ThrottleRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persistThrottleMap(map: Record<string, ThrottleRecord>): void {
  try {
    window.sessionStorage.setItem(THROTTLE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function PartnerLoginGate({
  lang,
  partners,
  loading,
  googleEmail,
  isGoogleSuperAdminVerified,
  googleBusy = false,
  googleError,
  onToggleLang,
  onGoogleSignIn,
  onDisconnectGoogle,
  onUnlock,
}: PartnerLoginGateProps) {
  const t = useTranslations(lang);
  const [selectedId, setSelectedId] = useState<string>('');
  const [mode, setMode] = useState<'pin' | 'pattern'>('pin');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [patternStatus, setPatternStatus] = useState<'idle' | 'error' | 'success'>('idle');
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [throttleMap, setThrottleMap] = useState<Record<string, ThrottleRecord>>(() =>
    typeof window !== 'undefined' ? loadThrottleMap() : {},
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activePartners = useMemo(
    () => partners.filter((p) => p.isActive !== false),
    [partners],
  );

  useEffect(() => {
    if (!selectedId && activePartners.length > 0) {
      const defaultProfile = isGoogleSuperAdminVerified
        ? activePartners.find((p) => isSuperAdminPartner(p)) || activePartners[0]
        : activePartners.find((p) => !getPartnerAuthMethods(p).includes('google')) ||
          activePartners[0];
      setSelectedId(defaultProfile.partnerId);
    }
  }, [activePartners, selectedId, isGoogleSuperAdminVerified]);

  // Tick timer whenever any partner has an active cooldown
  useEffect(() => {
    const hasActiveCooldown = Object.values(throttleMap).some(
      (rec) => rec.cooldownUntil > Date.now(),
    );
    if (!hasActiveCooldown) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [throttleMap]);

  const selectedPartner =
    activePartners.find((p) => p.partnerId === selectedId) || activePartners[0] || null;

  const isSelectedSuperAdmin = isSuperAdminPartner(selectedPartner);
  const selectedAuthMethods = selectedPartner
    ? getPartnerAuthMethods(selectedPartner)
    : [];
  const allowGoogle = selectedAuthMethods.includes('google');
  const allowPin = selectedAuthMethods.includes('password_pin');
  const allowPattern = selectedAuthMethods.includes('pattern_lock');

  const currentThrottle = selectedPartner
    ? throttleMap[selectedPartner.partnerId]
    : undefined;
  const cooldownLeft =
    currentThrottle && currentThrottle.cooldownUntil > nowMs
      ? Math.ceil((currentThrottle.cooldownUntil - nowMs) / 1000)
      : 0;

  const getInitials = (name: string) =>
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0].toUpperCase())
      .join('');

  const registerFailedAttempt = (partnerId: string, msg: string) => {
    setErrorMsg(msg);
    setThrottleMap((prev) => {
      const existing = prev[partnerId] || { attempts: 0, cooldownUntil: 0, lockouts: 0 };
      const nextAttempts = existing.attempts + 1;
      let nextRec: ThrottleRecord;
      if (nextAttempts >= MAX_ATTEMPTS) {
        const nextLockouts = existing.lockouts + 1;
        const durationSec = Math.min(300, BASE_COOLDOWN_SECONDS * Math.pow(2, nextLockouts - 1));
        nextRec = {
          attempts: 0,
          cooldownUntil: Date.now() + durationSec * 1000,
          lockouts: nextLockouts,
        };
        setNowMs(Date.now());
      } else {
        nextRec = {
          ...existing,
          attempts: nextAttempts,
        };
      }
      const nextMap = { ...prev, [partnerId]: nextRec };
      persistThrottleMap(nextMap);
      return nextMap;
    });
  };

  const resetThrottle = (partnerId: string) => {
    setThrottleMap((prev) => {
      if (!prev[partnerId]) return prev;
      const nextMap = { ...prev };
      delete nextMap[partnerId];
      persistThrottleMap(nextMap);
      return nextMap;
    });
  };

  const completeUnlock = (partner: PartnerProfile) => {
    setErrorMsg(null);
    resetThrottle(partner.partnerId);
    onUnlock({
      partnerId: partner.partnerId,
      displayName: partner.displayName,
      role: partner.role,
      titleBn: partner.titleBn || '',
    });
  };

  const handleSelectProfile = (partner: PartnerProfile) => {
    setSelectedId(partner.partnerId);
    setPin('');
    setShowPin(false);
    setErrorMsg(null);
    setPatternStatus('idle');
    setMode('pin');
  };

  const handleSuperAdminUnlock = () => {
    if (!selectedPartner || !isSelectedSuperAdmin || !isGoogleSuperAdminVerified) return;
    completeUnlock(selectedPartner);
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartner || !allowPin || !pin.trim() || verifying || cooldownLeft > 0) return;
    setVerifying(true);
    setErrorMsg(null);
    try {
      const ok = await verifySecret(pin.trim(), selectedPartner.pinSalt, selectedPartner.pinHash);
      if (ok) {
        completeUnlock(selectedPartner);
      } else {
        registerFailedAttempt(
          selectedPartner.partnerId,
          lang === 'bn'
            ? 'পাসওয়ার্ড বা পিন সঠিক নয়। আবার চেষ্টা করুন।'
            : 'Incorrect password or PIN. Please try again.',
        );
      }
    } catch {
      setErrorMsg(t.errorGeneric);
    } finally {
      setVerifying(false);
    }
  };

  const handlePatternComplete = async (nodes: number[]) => {
    if (!selectedPartner || !allowPattern || verifying || cooldownLeft > 0) return;
    if (!selectedPartner.hasPattern || !selectedPartner.patternSalt || !selectedPartner.patternHash) {
      return;
    }
    setVerifying(true);
    setErrorMsg(null);
    try {
      const ok = await verifySecret(
        formatPatternSecret(nodes),
        selectedPartner.patternSalt,
        selectedPartner.patternHash,
      );
      if (ok) {
        setPatternStatus('success');
        window.setTimeout(() => completeUnlock(selectedPartner), 180);
      } else {
        setPatternStatus('error');
        registerFailedAttempt(
          selectedPartner.partnerId,
          lang === 'bn'
            ? 'প্যাটার্নটি মেলেনি। আবার চেষ্টা করুন।'
            : 'Pattern did not match. Please try again.',
        );
        window.setTimeout(() => setPatternStatus('idle'), 700);
      }
    } catch {
      setPatternStatus('error');
      setErrorMsg(t.errorGeneric);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen text-[#1A2921] flex flex-col">
      {/* Glass Top Bar */}
      <header className="w-full px-5 sm:px-8 h-16 flex items-center justify-between border-b glass-bar">
        <div className="flex items-center gap-3">
          <BrandLogo size="md" />
          <div>
            <p className="font-display text-base font-bold text-[#143D2B] leading-none">
              {t.brand}
            </p>
            <p className="text-[11px] text-[#52645A] mt-0.5 leading-none">
              {t.brandSub}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleLang}
          className="min-h-[38px] px-4 rounded-xl glass-card text-xs font-semibold text-[#143D2B] hover:bg-white/80 transition-all cursor-pointer"
        >
          {lang === 'en' ? 'বাংলা' : 'EN'}
        </button>
      </header>

      {/* Main Centered Glass Partner Unlock Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 glass-card rounded-[28px] overflow-hidden">
          {/* Left: 3-Profile Switcher */}
          <div className="lg:col-span-5 glass-dark text-white p-6 sm:p-7 flex flex-col justify-between gap-6">
            <div>
              <div className="flex items-center gap-2 text-[#F5D2B5] text-xs font-semibold tracking-wide">
                <GlassIcon icon={Lock} tone="orange" size="xs" />
                <span>{lang === 'bn' ? 'অ্যাকাউন্ট আনলক' : 'ACCOUNT UNLOCK'}</span>
              </div>
              <h1 className="mt-3 font-display text-2xl font-bold tracking-tight">
                {lang === 'bn' ? 'আপনার নাম নির্বাচন করুন' : 'Select Your Account'}
              </h1>
              <p className="mt-1 text-xs text-[#EBF2EE]/80 leading-relaxed">
                {lang === 'bn'
                  ? 'আপনার নাম সিলেক্ট করে নির্ধারিত পদ্ধতিতে লগইন করুন।'
                  : 'Select your profile and sign in with your assigned login method.'}
              </p>

              <div className="mt-5 space-y-2.5">
                {loading ? (
                  <div className="py-10 flex flex-col items-center gap-2 text-[#EBF2EE]/80">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-xs">{t.loadingWorkspace}</span>
                  </div>
                ) : (
                  activePartners.map((partner) => {
                    const isSelected = selectedPartner?.partnerId === partner.partnerId;
                    return (
                      <button
                        key={partner.partnerId}
                        type="button"
                        onClick={() => handleSelectProfile(partner)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-center gap-3 cursor-pointer ${
                          isSelected
                            ? 'bg-white/95 text-[#143D2B] border-white shadow-[0_10px_24px_-10px_rgba(0,0,0,0.35)]'
                            : 'bg-white/10 text-white border-white/18 hover:bg-white/18'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-[13px] flex items-center justify-center font-display font-bold text-sm shrink-0 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)] ${
                            isSelected
                              ? 'bg-gradient-to-br from-[#F59E56] to-[#C25416] text-white'
                              : 'bg-white/16 text-white'
                          }`}
                        >
                          {getInitials(partner.displayName)}
                        </div>
                        <p className="text-sm font-semibold truncate flex-1">
                          {partner.displayName}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Connected Google account bar & Disconnect ONLY visible when Super Admin is selected */}
            {allowGoogle && googleEmail ? (
              <div className="pt-4 border-t border-white/15 flex items-center justify-between gap-2 text-[11px] text-[#EBF2EE]/80">
                <span className="truncate">{googleEmail}</span>
                <button
                  type="button"
                  onClick={onDisconnectGoogle}
                  className="inline-flex items-center gap-1 text-[#F5D2B5] hover:text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ডিসকানেক্ট' : 'Disconnect'}</span>
                </button>
              </div>
            ) : (
              <div className="pt-4 border-t border-white/15 text-[11px] text-[#EBF2EE]/60">
                {lang === 'bn'
                  ? 'নিরাপদ পাসওয়ার্ড ও প্যাটার্ন লক দ্বারা সুরক্ষিত'
                  : 'Protected with encrypted PIN & pattern lock'}
              </div>
            )}
          </div>

          {/* Right: Profile-Specific Unlock Method */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center gap-5">
            {selectedPartner && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <GlassIcon
                      icon={User}
                      tone={allowGoogle ? 'emerald' : 'slate'}
                      size="md"
                    />
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#143D2B] truncate min-w-0">
                      {selectedPartner.displayName}
                    </h2>
                  </div>

                  {/* Password/PIN & Pattern Lock tabs ONLY for Partners (not Super Admin) */}
                  {!allowGoogle && allowPin && allowPattern && (
                    <div className="inline-flex items-center gap-1 p-1 glass-seg rounded-2xl self-start shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('pin');
                          setErrorMsg(null);
                        }}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                          mode === 'pin'
                            ? 'glass-seg-active text-[#143D2B]'
                            : 'text-[#52645A] hover:text-[#143D2B]'
                        }`}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'পাসওয়ার্ড / পিন' : 'Password / PIN'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('pattern');
                          setErrorMsg(null);
                        }}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                          mode === 'pattern'
                            ? 'glass-seg-active text-[#143D2B]'
                            : 'text-[#52645A] hover:text-[#143D2B]'
                        }`}
                      >
                        <Grid3x3 className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'প্যাটার্ন লক' : 'Pattern Lock'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* SUPER ADMIN: Google Sign-In Only */}
                {allowGoogle ? (
                  <div className="space-y-4 pt-1">
                    {isGoogleSuperAdminVerified ? (
                      <div className="rounded-2xl bg-[#EBF2EE]/80 border border-[#143D2B]/15 p-5 space-y-4">
                        <div className="flex items-start gap-3">
                          <CheckCircle2 className="w-5 h-5 text-[#143D2B] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#143D2B]">
                              {lang === 'bn'
                                ? 'Google অ্যাকাউন্ট যাচাইকৃত'
                                : 'Google Account Verified'}
                            </p>
                            <p className="text-xs font-mono text-[#52645A] truncate mt-0.5">
                              {googleEmail || BOOTSTRAPPED_OWNER_EMAIL}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleSuperAdminUnlock}
                          className="w-full min-h-[52px] px-5 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
                        >
                          <Lock className="w-4 h-4" />
                          <span>
                            {lang === 'bn'
                              ? 'ড্যাশবোর্ডে প্রবেশ করুন'
                              : 'Unlock Dashboard'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={onDisconnectGoogle}
                          className="w-full min-h-[42px] px-4 rounded-2xl bg-white/75 border border-white/85 text-xs font-semibold text-red-700 hover:bg-red-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'Google ডিসকানেক্ট করুন' : 'Disconnect Google'}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-white/65 border border-white/85 p-5 space-y-4">
                        <p className="text-xs sm:text-sm text-[#52645A] leading-relaxed">
                          {lang === 'bn'
                            ? 'সাকিবুল ইসলাম সাব্বির শুধুমাত্র অনুমোদিত Google অ্যাকাউন্ট দিয়ে সাইন ইন করবেন।'
                            : 'Sakibul Islam Sabbir signs in exclusively with the verified Super Admin Google account.'}
                        </p>

                        {googleError === 'auth/unauthorized-domain' ? (
                          <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 space-y-2.5 text-xs text-amber-950">
                            <p className="font-semibold">
                              {lang === 'bn'
                                ? 'এই ডোমেইনটি Firebase-এ অনুমোদিত নয় (auth/unauthorized-domain)'
                                : 'Domain not authorized in Firebase (auth/unauthorized-domain)'}
                            </p>
                            <div className="flex items-center gap-2">
                              <code className="flex-1 min-w-0 truncate px-2.5 py-1.5 rounded-lg bg-white/90 border border-amber-200 font-mono text-[11px] text-[#143D2B]">
                                {typeof window !== 'undefined' ? window.location.hostname : ''}
                              </code>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(window.location.hostname);
                                    setCopiedDomain(true);
                                    window.setTimeout(() => setCopiedDomain(false), 2000);
                                  } catch {
                                    // ignore clipboard errors
                                  }
                                }}
                                className="min-h-[32px] px-2.5 rounded-lg bg-[#143D2B] text-white font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                {copiedDomain ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                <span>{copiedDomain ? (lang === 'bn' ? 'কপি হয়েছে' : 'Copied') : (lang === 'bn' ? 'কপি' : 'Copy')}</span>
                              </button>
                            </div>
                            <a
                              href={FIREBASE_AUTH_SETTINGS_URL}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#143D2B] underline font-semibold"
                            >
                              <span>
                                {lang === 'bn'
                                  ? 'Firebase Console → Authentication → Settings খুলুন'
                                  : 'Open Firebase Console → Authentication → Settings'}
                              </span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        ) : googleError ? (
                          <p className="text-xs font-medium text-red-700 bg-red-50/80 border border-red-200 rounded-xl px-3 py-2">
                            {googleError}
                          </p>
                        ) : null}

                        <button
                          type="button"
                          disabled={googleBusy}
                          onClick={onGoogleSignIn}
                          className="w-full min-h-[52px] px-5 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer"
                        >
                          {googleBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-4 h-4" />
                          )}
                          <span>
                            {lang === 'bn'
                              ? 'Google দিয়ে সাইন ইন করুন'
                              : 'Sign in with Google'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  /* PARTNERS: Password/PIN or Pattern Lock ONLY — ZERO Google UI */
                  <>
                    {cooldownLeft > 0 && (
                      <div className="rounded-2xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs font-medium text-amber-900">
                        {lang === 'bn'
                          ? `একাধিক ভুল চেষ্টা হয়েছে। অনুগ্রহ করে ${cooldownLeft} সেকেন্ড অপেক্ষা করুন।`
                          : `Too many failed attempts. Please wait ${cooldownLeft}s before trying again.`}
                      </div>
                    )}

                    {mode === 'pin' ? (
                      <form onSubmit={handlePinSubmit} className="space-y-4 pt-1">
                        <div>
                          <label
                            htmlFor="partner-pin-input"
                            className="block text-xs font-medium text-[#52645A] mb-1.5"
                          >
                            {lang === 'bn'
                              ? 'আপনার পাসওয়ার্ড বা পিন লিখুন'
                              : 'Enter your Password or PIN'}
                          </label>
                          <div className="relative">
                            <input
                              id="partner-pin-input"
                              type={showPin ? 'text' : 'password'}
                              inputMode="text"
                              autoComplete="off"
                              autoFocus
                              value={pin}
                              disabled={cooldownLeft > 0 || verifying}
                              onChange={(e) => {
                                setPin(e.target.value);
                                if (errorMsg) setErrorMsg(null);
                              }}
                              placeholder="••••••"
                              className="w-full min-h-[52px] pl-4 pr-12 rounded-2xl border border-white/85 bg-white/70 backdrop-blur-md shadow-[inset_0_1px_3px_rgba(20,61,43,0.08)] font-mono text-lg tracking-widest text-[#143D2B] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPin((v) => !v)}
                              aria-label={showPin ? 'Hide password' : 'Show password'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-xl text-[#52645A] hover:text-[#143D2B] flex items-center justify-center cursor-pointer"
                            >
                              {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        {errorMsg && (
                          <p className="text-xs font-medium text-red-700">{errorMsg}</p>
                        )}

                        <button
                          type="submit"
                          disabled={verifying || !pin.trim() || cooldownLeft > 0}
                          className="w-full min-h-[52px] px-5 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-55 cursor-pointer"
                        >
                          {verifying ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>{lang === 'bn' ? 'যাচাই হচ্ছে...' : 'Verifying...'}</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-4 h-4" />
                              <span>
                                {lang === 'bn' ? 'ড্যাশবোর্ডে প্রবেশ করুন' : 'Unlock Dashboard'}
                              </span>
                            </>
                          )}
                        </button>
                      </form>
                    ) : (
                      <div className="py-2 flex flex-col items-center">
                        {selectedPartner.hasPattern ? (
                          <>
                            <PatternLock
                              lang={lang}
                              mode="verify"
                              status={patternStatus}
                              disabled={verifying || cooldownLeft > 0}
                              message={errorMsg}
                              onComplete={handlePatternComplete}
                            />
                            {verifying && (
                              <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#52645A]">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>{lang === 'bn' ? 'যাচাই হচ্ছে...' : 'Verifying...'}</span>
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="w-full rounded-2xl glass-card p-6 text-center space-y-2.5">
                            <GlassIcon icon={Grid3x3} tone="orange" size="lg" className="mx-auto" />
                            <p className="text-sm font-semibold text-[#143D2B]">
                              {lang === 'bn'
                                ? 'প্যাটার্ন লক এখনো সেট করা হয়নি'
                                : 'Pattern lock is not set yet'}
                            </p>
                            <p className="text-xs text-[#52645A] max-w-sm mx-auto leading-relaxed">
                              {lang === 'bn'
                                ? 'প্রথমে পাসওয়ার্ড/পিন দিয়ে লগইন করুন। এরপর “পার্টনার ও সিকিউরিটি” পেজ থেকে প্যাটার্ন এঁকে সেভ করুন।'
                                : 'Unlock with your Password/PIN first, then draw and save a pattern inside Partners & Security.'}
                            </p>
                            <button
                              type="button"
                              onClick={() => setMode('pin')}
                              className="mt-2 min-h-[42px] px-5 rounded-xl btn-3d-forest text-white text-xs font-semibold cursor-pointer"
                            >
                              {lang === 'bn' ? 'পাসওয়ার্ড দিয়ে খুলুন' : 'Use Password / PIN'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                <div className="pt-3 border-t border-[#143D2B]/10">
                  <PWAInstallButton lang={lang} variant="inline" />
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
