import { useState } from 'react';
import { Check, Copy, ExternalLink, LogOut, ShieldAlert } from 'lucide-react';
import type { Language } from '@/src/types';
import { useTranslations } from '@/src/lib/i18n';
import { FIREBASE_AUTH_SETTINGS_URL, FIREBASE_PROJECT_ID } from '@/src/lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';
import { GlassIcon } from './GlassIcon';
import { BrandLogo } from './BrandLogo';

interface AuthGateProps {
  mode: 'signin' | 'unauthorized';
  lang: Language;
  onToggleLang: () => void;
  userEmail?: string | null;
  authError?: string | null;
  busy?: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function AuthGate({
  mode,
  lang,
  onToggleLang,
  userEmail,
  authError,
  busy = false,
  onSignIn,
  onSignOut,
}: AuthGateProps) {
  const t = useTranslations(lang);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const isUnauthDomain = authError === 'auth/unauthorized-domain';

  async function handleCopyDomain() {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2200);
    } catch {
      // Fallback ignored silently
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Brand / Sign-In Panel */}
      <div className="flex-1 lg:col-span-6 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo size="md" />
            <span className="font-display text-lg font-bold tracking-tight text-[#143D2B] whitespace-nowrap">
              {t.brandFull}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="min-h-[40px] px-4 py-1.5 rounded-xl glass-card text-xs font-semibold text-[#143D2B] hover:scale-[1.02] transition-all cursor-pointer whitespace-nowrap"
          >
            {lang === 'en' ? 'বাংলা' : 'EN'}
          </button>
        </div>

        <div className="my-10 lg:my-0 max-w-md w-full mx-auto lg:mx-0 glass-card rounded-3xl p-7 sm:p-9">
          {mode === 'signin' ? (
            <>
              <div className="flex items-center gap-3 mb-4">
                <BrandLogo size="lg" />
                <div>
                  <p className="text-xs font-semibold text-[#D96B27]">
                    {t.authEyebrow}
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight leading-tight">
                    {t.authTitle}
                  </h1>
                </div>
              </div>
              <p className="text-sm sm:text-base text-[#52645A] leading-relaxed">
                {t.authSubtitle}
              </p>

              {authError && isUnauthDomain ? (
                <div className="mt-5 p-4 rounded-2xl border border-amber-300/80 bg-amber-50/90 backdrop-blur-md space-y-3 text-left">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-[#B85518] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm font-bold text-[#7C2D12]">
                        {lang === 'bn'
                          ? 'এই ডোমেইনটি Firebase-এ অনুমোদিত নয় (auth/unauthorized-domain)'
                          : 'Domain not authorized in Firebase (auth/unauthorized-domain)'}
                      </p>
                      <p className="text-[11px] sm:text-xs text-[#7C2D12]/90 leading-relaxed">
                        {lang === 'bn'
                          ? 'নিচের ডোমেইনটি কপি করে Firebase Console → Authentication → Settings → Authorized domains → Add domain-এ যুক্ত করুন।'
                          : 'Copy this domain and add it under Firebase Console → Authentication → Settings → Authorized domains → Add domain.'}
                      </p>
                    </div>
                  </div>

                  {currentHost && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-white/90 border border-amber-200 px-3 py-2">
                      <code className="text-[11px] font-mono text-[#143D2B] truncate select-all">
                        {currentHost}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyDomain}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#143D2B] text-white text-[11px] font-semibold cursor-pointer hover:bg-[#1D523B]"
                      >
                        {copiedDomain ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>{lang === 'bn' ? 'কপি হয়েছে' : 'Copied'}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>{lang === 'bn' ? 'কপি' : 'Copy'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  <a
                    href={FIREBASE_AUTH_SETTINGS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-[#D96B27] text-white text-xs font-semibold hover:bg-[#B85518] transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <span>
                      {lang === 'bn'
                        ? `Firebase Settings খুলুন (${FIREBASE_PROJECT_ID})`
                        : `Open Firebase Settings (${FIREBASE_PROJECT_ID})`}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ) : authError ? (
                <div className="mt-5 p-3.5 rounded-2xl border border-red-200/80 bg-red-50/85 backdrop-blur-md text-sm text-red-800">
                  {authError}
                </div>
              ) : null}

              <button
                type="button"
                disabled={busy}
                onClick={onSignIn}
                className="mt-6 w-full min-h-[50px] px-6 py-3 rounded-2xl btn-3d-forest text-white text-sm font-semibold active:scale-[0.99] transition-all flex items-center justify-center gap-3 disabled:opacity-60 cursor-pointer"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#FFFFFF"
                    d="M21.35 11.1H12v3.2h5.35c-.25 1.35-1 2.5-2.15 3.25v2.7h3.45c2-1.85 3.2-4.6 3.2-7.85 0-.75-.05-1.5-.2-2.2z"
                    opacity="0.92"
                  />
                  <path
                    fill="#FDE68A"
                    d="M12 22c2.7 0 4.95-.9 6.6-2.45l-3.45-2.7c-.95.65-2.15 1.05-3.15 1.05-2.45 0-4.5-1.65-5.25-3.85H3.2v2.8C4.85 20.1 8.15 22 12 22z"
                  />
                  <path
                    fill="#EBF2EE"
                    d="M6.75 14.05c-.2-.6-.3-1.2-.3-1.85s.1-1.25.3-1.85V7.55H3.2C2.45 9.05 2 10.6 2 12.2s.45 3.15 1.2 4.65l3.55-2.8z"
                  />
                  <path
                    fill="#FFFFFF"
                    d="M12 6.5c1.45 0 2.75.5 3.8 1.5l2.85-2.85C16.95 3.55 14.7 2.5 12 2.5 8.15 2.5 4.85 4.4 3.2 7.55l3.55 2.8C7.5 8.15 9.55 6.5 12 6.5z"
                  />
                </svg>
                <span>{busy ? '...' : t.signInWithGoogle}</span>
              </button>

              <PWAInstallButton lang={lang} variant="inline" />

              <p className="mt-5 text-xs text-[#52645A]">
                {t.currencyNote}
              </p>
            </>
          ) : (
            <>
              <div className="mb-5">
                <GlassIcon icon={ShieldAlert} tone="orange" size="lg" />
              </div>
              <h1 className="font-display text-3xl font-bold text-[#143D2B] tracking-tight">
                {t.unauthorizedTitle}
              </h1>
              <p className="mt-3 text-base text-[#52645A] leading-relaxed">
                {t.unauthorizedDesc}
              </p>
              {userEmail && (
                <p className="mt-4 text-sm font-mono text-[#1A2921] bg-white/70 border border-white/85 rounded-xl px-4 py-2.5 inline-block">
                  {userEmail}
                </p>
              )}
              <div className="mt-7">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-[46px] px-5 py-2.5 rounded-2xl btn-3d-forest text-white text-sm font-semibold transition-all inline-flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t.signOut}</span>
                </button>
              </div>
            </>
          )}
        </div>

        <p className="text-xs text-[#52645A]">
          {t.brandFull} · {t.brandSub}
        </p>
      </div>

      {/* Right Editorial Food Visual */}
      <div className="hidden lg:block lg:col-span-6 relative overflow-hidden bg-[#14412C]">
        <img
          src="/src/assets/images/brand_auth_visual_1798021398232.jpg"
          alt="Deshi Aura Healthy Bites Masala Tea and Chia Oats Bowl"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0C261B]/82 via-[#143D2B]/22 to-transparent" />
        <div className="absolute bottom-10 left-10 right-10 glass-dark rounded-3xl p-6 text-white">
          <div className="flex items-center gap-4 mb-3">
            <BrandLogo size="lg" />
            <p className="font-display text-2xl font-semibold leading-snug text-balance">
              Deshi Aura – Healthy Bites
            </p>
          </div>
          <p className="text-sm text-[#EBF2EE]/85">
            Morning & afternoon shifts, offline auto-sync, daily profit tracking & printable audit reports.
          </p>
        </div>
      </div>
    </div>
  );
}
