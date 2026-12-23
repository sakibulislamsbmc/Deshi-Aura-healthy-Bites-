import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import type { Language } from '@/src/types';

interface OfflineIndicatorProps {
  lang: Language;
}

export function OfflineIndicator({ lang }: OfflineIndicatorProps) {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-6 left-4 right-4 sm:right-auto z-40 no-print"
    >
      <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#D96B27] text-white text-xs font-semibold">
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span>
          {lang === 'bn'
            ? 'অফলাইন মোড — সংযোগ ফিরলে ডাটা সিঙ্ক হবে।'
            : 'Offline Mode — Cached interface active.'}
        </span>
      </div>
    </div>
  );
}
