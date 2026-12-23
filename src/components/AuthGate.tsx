import { LogOut, ShieldAlert, Leaf } from 'lucide-react';
import type { Language } from '@/src/types';
import { useTranslations } from '@/src/lib/i18n';
import { PWAInstallButton } from './PWAInstallButton';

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

  return (
    <div className="min-h-screen bg-[#F9F7F2] flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Brand / Sign-In Panel */}
      <div className="flex-1 lg:col-span-6 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#143D2B] text-[#F9F7F2] flex items-center justify-center shrink-0">
              <Leaf className="w-5 h-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-[#143D2B] whitespace-nowrap">
              {t.brandFull}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#E6E0D4] bg-white text-xs font-semibold text-[#143D2B] hover:bg-[#EBF2EE] transition-colors cursor-pointer whitespace-nowrap"
          >
            {lang === 'en' ? 'বাংলা' : 'EN'}
          </button>
        </div>

        <div className="my-10 lg:my-0 max-w-md w-full mx-auto lg:mx-0">
          {mode === 'signin' ? (
            <>
              <p className="text-xs font-semibold text-[#D96B27] mb-3">
                {t.authEyebrow}
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#143D2B] tracking-tight leading-tight text-balance">
                {t.authTitle}
              </h1>
              <p className="mt-3 text-base text-[#56655D] leading-relaxed">
                {t.authSubtitle}
              </p>

              {authError && (
                <div className="mt-5 p-3.5 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
                  {authError}
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={onSignIn}
                className="mt-7 w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#143D2B] text-white text-sm font-semibold hover:bg-[#1D523B] active:scale-[0.99] transition-all flex items-center justify-center gap-3 disabled:opacity-60 cursor-pointer"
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

              <p className="mt-5 text-xs text-[#56655D]">
                {t.currencyNote}
              </p>
            </>
          ) : (
            <>
              <div className="w-12 h-12 rounded-2xl bg-[#FDF1E8] text-[#D96B27] flex items-center justify-center mb-5">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h1 className="font-display text-3xl font-bold text-[#143D2B] tracking-tight">
                {t.unauthorizedTitle}
              </h1>
              <p className="mt-3 text-base text-[#56655D] leading-relaxed">
                {t.unauthorizedDesc}
              </p>
              {userEmail && (
                <p className="mt-4 text-sm font-mono text-[#1E2B24] bg-white border border-[#E6E0D4] rounded-xl px-4 py-2.5 inline-block">
                  {userEmail}
                </p>
              )}
              <div className="mt-7">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#143D2B] text-white text-sm font-semibold hover:bg-[#1D523B] transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t.signOut}</span>
                </button>
              </div>
            </>
          )}
        </div>

        <p className="text-xs text-[#56655D]">
          {t.brandFull} · {t.brandSub}
        </p>
      </div>

      {/* Right Editorial Food Visual */}
      <div className="hidden lg:block lg:col-span-6 relative overflow-hidden bg-[#143D2B]">
        <img
          src="/src/assets/images/brand_auth_visual_1798021398232.jpg"
          alt="Deshi Aura Healthy Bites Masala Tea and Chia Oats Bowl"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0C261B]/80 via-[#143D2B]/20 to-transparent" />
        <div className="absolute bottom-10 left-10 right-10 text-white">
          <p className="font-display text-2xl font-semibold leading-snug max-w-md text-balance">
            Fast daily entries, accurate historical pricing, and printable sales reports.
          </p>
          <p className="mt-2 text-sm text-[#EBF2EE]/85">
            Masala Tea · Brown Sandwich · Chia Bowl · Oats Bowl · Power Protein Box · Mix Protein Salad
          </p>
        </div>
      </div>
    </div>
  );
}
