import { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import type { Language } from '@/src/types';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';

interface PWAInstallButtonProps {
  lang: Language;
  variant?: 'compact' | 'sidebar' | 'inline';
}

export function PWAInstallButton({ lang, variant = 'sidebar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide completely once running as an installed standalone mobile app
  if (isInstalled) return null;

  const label = lang === 'bn' ? 'অ্যাপ ইন্সটল' : 'Install App';
  const shortLabel = lang === 'bn' ? 'ইন্সটল' : 'Install';

  async function handleClick() {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  }

  return (
    <>
      {variant === 'compact' && (
        <button
          type="button"
          onClick={handleClick}
          aria-label={label}
          className="min-h-[36px] px-2.5 rounded-lg bg-[#D96B27] hover:bg-[#B85518] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{shortLabel}</span>
        </button>
      )}

      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FDF1E8] border border-[#D96B27]/25 text-[#B85518] hover:bg-[#D96B27] hover:text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>{label}</span>
        </button>
      )}

      {variant === 'inline' && (
        <button
          type="button"
          onClick={handleClick}
          className="mt-3 w-full min-h-[44px] px-5 py-2.5 rounded-xl border border-[#143D2B]/25 bg-white text-[#143D2B] hover:bg-[#EBF2EE] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Smartphone className="w-4 h-4 shrink-0 text-[#D96B27]" />
          <span>{lang === 'bn' ? 'মোবাইল অ্যাপ হিসেবে ইন্সটল করুন' : 'Install as Mobile App'}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E6E0D4] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Deshi Aura"
                  className="w-11 h-11 rounded-xl shrink-0"
                />
                <div>
                  <h2
                    id="pwa-install-guide-title"
                    className="font-display text-lg font-semibold text-[#143D2B] leading-tight"
                  >
                    {lang === 'bn' ? 'মোবাইল অ্যাপ ইন্সটল করুন' : 'Install Deshi Aura App'}
                  </h2>
                  <p className="text-xs text-[#56655D] mt-0.5">
                    {isIOS ? 'iPhone / iPad (Safari)' : 'Android / Chrome'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#56655D] hover:bg-[#F9F7F2] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-[#1E2B24] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#D96B27] mt-0.5">1.</span>
                  <span>
                    {lang === 'bn' ? (
                      <>
                        Safari ব্রাউজারের নিচে <strong>Share</strong> আইকনে{' '}
                        <Share className="inline w-4 h-4 text-[#143D2B] align-text-bottom" /> ট্যাপ করুন।
                      </>
                    ) : (
                      <>
                        Tap the <strong>Share</strong> button{' '}
                        <Share className="inline w-4 h-4 text-[#143D2B] align-text-bottom" /> in Safari&apos;s toolbar.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#D96B27] mt-0.5">2.</span>
                  <span>
                    {lang === 'bn' ? (
                      <>
                        নিচে স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।
                      </>
                    ) : (
                      <>
                        Scroll down and tap <strong>Add to Home Screen</strong>.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#D96B27] mt-0.5">3.</span>
                  <span>
                    {lang === 'bn' ? (
                      <>
                        উপরে ডানপাশে <strong>Add</strong> চাপুন — অ্যাপটি হোম স্ক্রিনে যুক্ত হয়ে যাবে।
                      </>
                    ) : (
                      <>
                        Tap <strong>Add</strong> in the top-right corner to launch it like a native app.
                      </>
                    )}
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-[#1E2B24] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#D96B27] mt-0.5">1.</span>
                  <span>
                    {lang === 'bn' ? (
                      <>
                        Chrome ব্রাউজারের উপরে ডানপাশে মেনু{' '}
                        <MoreVertical className="inline w-4 h-4 text-[#143D2B] align-text-bottom" /> বাটনে ট্যাপ করুন।
                      </>
                    ) : (
                      <>
                        Tap the browser menu{' '}
                        <MoreVertical className="inline w-4 h-4 text-[#143D2B] align-text-bottom" /> in Chrome&apos;s top-right corner.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#D96B27] mt-0.5">2.</span>
                  <span>
                    {lang === 'bn' ? (
                      <>
                        <strong>Install app</strong> অথবা <strong>Add to Home screen</strong> অপশনে ট্যাপ করুন।
                      </>
                    ) : (
                      <>
                        Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#D96B27] mt-0.5">3.</span>
                  <span>
                    {lang === 'bn' ? (
                      <>
                        নিশ্চিত করলে <strong>Deshi Aura</strong> আপনার ফোনের অ্যাপ লিস্টে যুক্ত হয়ে যাবে।
                      </>
                    ) : (
                      <>
                        Confirm to add <strong>Deshi Aura</strong> directly to your home screen and app drawer.
                      </>
                    )}
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#143D2B] hover:bg-[#1D523B] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {lang === 'bn' ? 'বুঝেছি' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
