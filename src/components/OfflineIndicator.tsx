import { useEffect, useState } from 'react';
import { CheckCircle2, CloudOff, RefreshCw } from 'lucide-react';
import type { Language } from '@/src/types';
import { clearPendingSyncCount, getPendingSyncCount } from '@/src/lib/offlineCache';
import { flushPendingOfflineWrites } from '@/src/lib/firebase';

interface OfflineIndicatorProps {
  lang: Language;
  onSynced?: () => void;
}

export function OfflineIndicator({ lang, onSynced }: OfflineIndicatorProps) {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingCount, setPendingCount] = useState(() => getPendingSyncCount());
  const [syncing, setSyncing] = useState(false);
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    const syncListener = (e: Event) => {
      const detail = (e as CustomEvent<number>).detail;
      setPendingCount(typeof detail === 'number' ? detail : getPendingSyncCount());
    };

    const runAutoSync = async () => {
      if (!navigator.onLine) return;
      const pending = getPendingSyncCount();
      if (pending === 0) return;
      setSyncing(true);
      try {
        await flushPendingOfflineWrites();
        clearPendingSyncCount();
        setPendingCount(0);
        setJustSynced(true);
        onSynced?.();
        window.setTimeout(() => setJustSynced(false), 3500);
      } finally {
        setSyncing(false);
      }
    };

    const onOnline = () => {
      setIsOnline(true);
      runAutoSync();
    };
    const onOffline = () => {
      setIsOnline(false);
      setJustSynced(false);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('deshi-aura-sync-change', syncListener);

    // Also attempt sync on mount if device is online with queued offline edits
    if (navigator.onLine && getPendingSyncCount() > 0) {
      runAutoSync();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('deshi-aura-sync-change', syncListener);
    };
  }, [onSynced]);

  if (isOnline && !syncing && !justSynced) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-6 left-4 right-4 sm:right-auto z-40 no-print"
    >
      <div
        className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-white text-xs font-semibold backdrop-blur-xl border border-white/30 shadow-[0_12px_28px_-8px_rgba(0,0,0,0.3)] ${
          !isOnline
            ? 'bg-[#D96B27]/92'
            : syncing
              ? 'bg-[#174A34]/92'
              : 'bg-[#1A9A6B]/92'
        }`}
      >
        {!isOnline ? (
          <>
            <CloudOff className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'bn'
                ? `অফলাইন মোড — সব কাজ চালু আছে${pendingCount > 0 ? ` (${pendingCount}টি সিঙ্কের অপেক্ষায়)` : ''}`
                : `Offline Mode — Working locally${pendingCount > 0 ? ` (${pendingCount} queued)` : ''}`}
            </span>
          </>
        ) : syncing ? (
          <>
            <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
            <span>
              {lang === 'bn'
                ? 'অনলাইনে যুক্ত — ডাটাবেসে সিঙ্ক হচ্ছে...'
                : 'Back online — Syncing changes...'}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'bn'
                ? 'সব তথ্য ডাটাবেসে সফলভাবে আপডেট হয়েছে!'
                : 'All offline changes synced to cloud!'}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
