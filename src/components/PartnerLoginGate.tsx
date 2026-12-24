import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Grid3x3,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  User,
} from 'lucide-react';
import type {
  ActivePartnerSession,
  Language,
  PartnerProfile,
} from '@/src/types';
import { formatPatternSecret, verifySecret } from '@/src/lib/crypto';
import { useTranslations } from '@/src/lib/i18n';
import { PatternLock } from './PatternLock';
import { PWAInstallButton } from './PWAInstallButton';
import { GlassIcon } from './GlassIcon';
import { BrandLogo } from './BrandLogo';

interface PartnerLoginGateProps {
  lang: Language;
  partners: PartnerProfile[];
  loading: boolean;
  connectedEmail?: string | null;
  onToggleLang: () => void;
  onUnlock: (session: ActivePartnerSession) => void;
  onDisconnectGoogle: () => void;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 5;

export function PartnerLoginGate({
  lang,
  partners,
  loading,
  connectedEmail,
  onToggleLang,
  onUnlock,
  onDisconnectGoogle,
}: PartnerLoginGateProps) {
  const t = useTranslations(lang);
  const [selectedId, setSelectedId] = useState<string>('');
  const [mode, setMode] = useState<'pin' | 'pattern'>('pin');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [patternStatus, setPatternStatus] = useState<'idle' | 'error' | 'success'>('idle');
  const [, setAttempts] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  const activePartners = partners.filter((p) => p.isActive !== false);

  useEffect(() => {
    if (!selectedId && activePartners.length > 0) {
      setSelectedId(activePartners[0].partnerId);
    }
  }, [activePartners, selectedId]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const id = window.setInterval(() => {
      setCooldownLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownLeft]);

  const selectedPartner =
    activePartners.find((p) => p.partnerId === selectedId) || activePartners[0] || null;

  const getInitials = (name: string) =>
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0].toUpperCase())
      .join('');

  const registerFailedAttempt = (msg: string) => {
    setErrorMsg(msg);
    setAttempts((prev) => {
      const next = prev + 1;
      if (next >= MAX_ATTEMPTS) {
        setCooldownLeft(COOLDOWN_SECONDS);
        return 0;
      }
      return next;
    });
  };

  const completeUnlock = (partner: PartnerProfile) => {
    setErrorMsg(null);
    setAttempts(0);
    onUnlock({
      partnerId: partner.partnerId,
      displayName: partner.displayName,
      role: partner.role,
      titleBn: '',
    });
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartner || !pin.trim() || verifying || cooldownLeft > 0) return;
    setVerifying(true);
    setErrorMsg(null);
    try {
      const ok = await verifySecret(pin.trim(), selectedPartner.pinSalt, selectedPartner.pinHash);
      if (ok) {
        completeUnlock(selectedPartner);
      } else {
        registerFailedAttempt(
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
    if (!selectedPartner || verifying || cooldownLeft > 0) return;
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
          {/* Left: Account Picker — NO role labels, equal clean presentation */}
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
                  ? 'হিসাব-নিকাশ শুরু করতে আপনার নাম নির্বাচন করে পাসওয়ার্ড বা প্যাটার্ন লক দিন।'
                  : 'Choose your name and unlock with your Password/PIN or Pattern Lock.'}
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
                        onClick={() => {
                          setSelectedId(partner.partnerId);
                          setPin('');
                          setErrorMsg(null);
                          setPatternStatus('idle');
                        }}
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

            <div className="pt-4 border-t border-white/15 flex items-center justify-between gap-2 text-[11px] text-[#EBF2EE]/75">
              <span className="truncate">{connectedEmail || 'Connected'}</span>
              <button
                type="button"
                onClick={onDisconnectGoogle}
                className="inline-flex items-center gap-1 text-[#F5D2B5] hover:text-white font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'ডিসকানেক্ট' : 'Disconnect'}</span>
              </button>
            </div>
          </div>

          {/* Right: Unlock Method */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center gap-5">
            {selectedPartner && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <GlassIcon icon={User} tone="slate" size="md" />
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#143D2B] truncate">
                      {selectedPartner.displayName}
                    </h2>
                  </div>

                  {/* Liquid Glass Segmented Switch */}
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
                </div>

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
                          <span>{lang === 'bn' ? 'ড্যাশবোর্ডে প্রবেশ করুন' : 'Unlock Dashboard'}</span>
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
