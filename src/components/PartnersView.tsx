import { useEffect, useMemo, useState } from 'react';
import {
  Grid3x3,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  type ActivePartnerSession,
  type AuthorizedEmail,
  type Language,
  type PartnerDrawing,
  type PartnerProfile,
} from '@/src/types';
import { formatBDT } from '@/src/lib/dates';
import { buildPartnerDrawingSummary } from '@/src/lib/analytics';
import { verifySecret } from '@/src/lib/crypto';
import {
  addAuthorizedEmail,
  clearPartnerPattern,
  deleteAuthorizedEmail,
  fetchAuthorizedEmails,
  updatePartnerPattern,
  updatePartnerPin,
} from '@/src/lib/salesService';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { useTranslations } from '@/src/lib/i18n';
import { PatternLock } from './PatternLock';
import { ConfirmDialog } from './ConfirmDialog';
import { GlassIcon } from './GlassIcon';

interface PartnersViewProps {
  lang: Language;
  activePartner: ActivePartnerSession;
  partners: PartnerProfile[];
  drawings: PartnerDrawing[];
  onRefreshPartners: () => Promise<void>;
  onLockApp: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function PartnersView({
  lang,
  activePartner,
  partners,
  drawings,
  onRefreshPartners,
  onLockApp,
  onNotify,
}: PartnersViewProps) {
  const t = useTranslations(lang);
  const isOwner = activePartner.role === 'owner';

  const [authorizedEmails, setAuthorizedEmails] = useState<AuthorizedEmail[]>([]);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newEmailName, setNewEmailName] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [deleteEmailTarget, setDeleteEmailTarget] = useState<AuthorizedEmail | null>(null);

  // PIN change modal
  const [pinTarget, setPinTarget] = useState<PartnerProfile | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Pattern setup modal — single clear draw → explicit Save Pattern button!
  const [patternTarget, setPatternTarget] = useState<PartnerProfile | null>(null);
  const [patternError, setPatternError] = useState<string | null>(null);
  const [savingPattern, setSavingPattern] = useState(false);

  const drawingTotals = useMemo(() => {
    const summary = buildPartnerDrawingSummary(drawings);
    return new Map(summary.map((s) => [s.partnerId, s.amount]));
  }, [drawings]);

  useEffect(() => {
    if (!isOwner) return;
    let cancelled = false;
    async function load() {
      setLoadingEmails(true);
      try {
        const list = await fetchAuthorizedEmails();
        if (!cancelled) setAuthorizedEmails(list);
      } catch (err) {
        if (!cancelled) onNotify('error', extractFriendlyErrorMessage(err, t.errorLoad));
      } finally {
        if (!cancelled) setLoadingEmails(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner]);

  const canManagePartner = (p: PartnerProfile) =>
    isOwner || p.partnerId === activePartner.partnerId;

  async function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    if (!pinTarget) return;
    if (nextPin.trim().length < 4) {
      onNotify(
        'error',
        lang === 'bn'
          ? 'পাসওয়ার্ড বা পিন কমপক্ষে ৪ অক্ষরের হতে হবে।'
          : 'Password/PIN must be at least 4 characters.',
      );
      return;
    }
    if (nextPin.trim() !== confirmPin.trim()) {
      onNotify(
        'error',
        lang === 'bn' ? 'নতুন পাসওয়ার্ড দুটি মেলেনি।' : 'New passwords do not match.',
      );
      return;
    }

    setSavingPin(true);
    try {
      if (!isOwner) {
        const ok = await verifySecret(currentPin.trim(), pinTarget.pinSalt, pinTarget.pinHash);
        if (!ok) {
          onNotify(
            'error',
            lang === 'bn' ? 'বর্তমান পাসওয়ার্ড সঠিক নয়।' : 'Current password is incorrect.',
          );
          setSavingPin(false);
          return;
        }
      }
      await updatePartnerPin(pinTarget.partnerId, nextPin.trim());
      await onRefreshPartners();
      setPinTarget(null);
      setCurrentPin('');
      setNextPin('');
      setConfirmPin('');
      onNotify(
        'success',
        lang === 'bn' ? 'পাসওয়ার্ড সফলভাবে আপডেট হয়েছে।' : 'Password/PIN updated successfully.',
      );
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSavingPin(false);
    }
  }

  async function handleSaveDrawnPattern(nodes: number[]) {
    if (!patternTarget) return;
    setSavingPattern(true);
    setPatternError(null);
    try {
      await updatePartnerPattern(patternTarget.partnerId, nodes);
      await onRefreshPartners();
      setPatternTarget(null);
      onNotify(
        'success',
        lang === 'bn'
          ? 'প্যাটার্ন লক সফলভাবে সেভ হয়েছে! এখন প্যাটার্ন দিয়ে লগইন করতে পারবেন।'
          : 'Pattern lock saved! You can now unlock with your pattern.',
      );
    } catch (err) {
      setPatternError(extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSavingPattern(false);
    }
  }

  async function handleRemovePattern(partner: PartnerProfile) {
    try {
      await clearPartnerPattern(partner.partnerId);
      await onRefreshPartners();
      onNotify(
        'success',
        lang === 'bn' ? 'প্যাটার্ন লক সরানো হয়েছে।' : 'Pattern lock removed.',
      );
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    }
  }

  async function handleAddEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setSavingEmail(true);
    try {
      await addAuthorizedEmail(newEmail.trim(), newEmailName.trim() || newEmail.trim(), 'partner');
      const list = await fetchAuthorizedEmails();
      setAuthorizedEmails(list);
      setNewEmail('');
      setNewEmailName('');
      onNotify(
        'success',
        lang === 'bn' ? 'অনুমোদিত ইমেইল যুক্ত হয়েছে।' : 'Authorized email added.',
      );
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSavingEmail(false);
    }
  }

  async function handleConfirmDeleteEmail() {
    if (!deleteEmailTarget) return;
    try {
      await deleteAuthorizedEmail(deleteEmailTarget.email);
      setAuthorizedEmails((prev) => prev.filter((item) => item.email !== deleteEmailTarget.email));
      setDeleteEmailTarget(null);
      onNotify(
        'success',
        lang === 'bn' ? 'ইমেইল অনুমোদন সরানো হয়েছে।' : 'Email access removed.',
      );
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    }
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.partnersTitle}
          </h1>
          <p className="mt-1 text-sm text-[#52645A] max-w-2xl">
            {t.partnersSubtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={onLockApp}
          className="min-h-[44px] px-4 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Lock className="w-4 h-4" />
          <span>{t.lockApp}</span>
        </button>
      </section>

      {/* 3 Partner Glass Cards — NO role labels or crown/shield badges */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {partners.map((partner) => {
          const isMe = partner.partnerId === activePartner.partnerId;
          const canEdit = canManagePartner(partner);
          const totalDrawn = drawingTotals.get(partner.partnerId) || 0;

          return (
            <div
              key={partner.partnerId}
              className={`glass-card rounded-3xl p-5 flex flex-col justify-between gap-4 ${
                isMe ? 'ring-2 ring-[#143D2B]/25' : ''
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <GlassIcon
                      icon={User}
                      tone={isMe ? 'orange' : 'forest'}
                      size="md"
                    />
                    <h2 className="font-display text-base font-bold text-[#143D2B] truncate">
                      {partner.displayName}
                    </h2>
                  </div>
                  {isMe && (
                    <span className="text-[11px] font-semibold text-[#143D2B] shrink-0">
                      {lang === 'bn' ? 'সক্রিয়' : 'Active'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#143D2B]/10">
                  <div>
                    <p className="text-[11px] text-[#52645A]">
                      {lang === 'bn' ? 'লক স্ট্যাটাস' : 'Lock Method'}
                    </p>
                    <p className="text-xs font-semibold text-[#143D2B] mt-0.5">
                      {partner.hasPattern
                        ? lang === 'bn'
                          ? 'পিন + প্যাটার্ন'
                          : 'PIN + Pattern'
                        : lang === 'bn'
                          ? 'শুধু পিন'
                          : 'PIN Only'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#52645A]">
                      {lang === 'bn' ? 'ব্যক্তিগত উত্তোলন' : 'Personal Drawings'}
                    </p>
                    <p className="text-xs font-mono font-bold text-[#D96B27] tabular-nums mt-0.5">
                      {formatBDT(totalDrawn)}
                    </p>
                  </div>
                </div>
              </div>

              {canEdit && (
                <div className="space-y-2 pt-2 border-t border-[#143D2B]/10">
                  <button
                    type="button"
                    onClick={() => {
                      setPinTarget(partner);
                      setCurrentPin('');
                      setNextPin('');
                      setConfirmPin('');
                    }}
                    className="w-full min-h-[42px] px-3 rounded-2xl bg-white/75 hover:bg-white border border-white/90 text-xs font-semibold text-[#143D2B] inline-flex items-center justify-center gap-1.5 shadow-[0_4px_12px_-6px_rgba(20,61,43,0.18)] cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'bn' ? 'পাসওয়ার্ড / পিন পরিবর্তন' : 'Change Password / PIN'}
                    </span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPatternTarget(partner);
                        setPatternError(null);
                      }}
                      className="flex-1 min-h-[42px] px-3 rounded-2xl btn-3d-forest text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Grid3x3 className="w-3.5 h-3.5" />
                      <span>
                        {partner.hasPattern
                          ? lang === 'bn'
                            ? 'প্যাটার্ন পরিবর্তন'
                            : 'Update Pattern'
                          : lang === 'bn'
                            ? 'প্যাটার্ন সেট করুন'
                            : 'Set Pattern'}
                      </span>
                    </button>
                    {partner.hasPattern && (
                      <button
                        type="button"
                        onClick={() => handleRemovePattern(partner)}
                        title={lang === 'bn' ? 'প্যাটার্ন মুছুন' : 'Remove pattern'}
                        className="min-w-[42px] min-h-[42px] rounded-2xl bg-white/75 border border-white/90 text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Authorized Gmail Access (visible only to account with permission, no role badge) */}
      {isOwner && (
        <section className="glass-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <GlassIcon icon={Mail} tone="sky" size="md" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#143D2B]">
                {lang === 'bn'
                  ? 'পার্টনারদের ফোনের জন্য অনুমোদিত ইমেইল (Gmail)'
                  : 'Authorized Gmail Access'}
              </h2>
              <p className="text-xs text-[#52645A] mt-0.5 leading-relaxed">
                {lang === 'bn'
                  ? 'অন্যান্য ফোনে প্রথমবার ডাটাবেস যুক্ত করার জন্য তাদের Gmail এখানে অ্যাড করুন। একবার কানেক্ট করলে প্রতিদিন পাসওয়ার্ড বা প্যাটার্ন লক দিয়েই ব্যবহার করতে পারবেন।'
                  : 'Add Gmail addresses so other phones can connect once via Google Sign-In.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleAddEmail} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={newEmailName}
              onChange={(e) => setNewEmailName(e.target.value)}
              placeholder={lang === 'bn' ? 'নাম (যেমন: Rumman)' : 'Name (e.g., Rumman)'}
              className="sm:col-span-4 min-h-[42px] rounded-2xl border border-white/85 bg-white/70 px-3.5 text-sm text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="name@gmail.com"
              className="sm:col-span-5 min-h-[42px] rounded-2xl border border-white/85 bg-white/70 px-3.5 text-sm text-[#1A2921] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            />
            <button
              type="submit"
              disabled={savingEmail}
              className="sm:col-span-3 min-h-[42px] px-4 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {savingEmail ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>{lang === 'bn' ? 'যুক্ত করুন' : 'Add Gmail'}</span>
            </button>
          </form>

          <div className="divide-y divide-[#143D2B]/10 rounded-2xl bg-white/55 border border-white/80 overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#143D2B] truncate">
                  Sakibul Islam Sabbir
                </p>
                <p className="text-xs font-mono text-[#52645A] truncate">
                  {BOOTSTRAPPED_OWNER_EMAIL}
                </p>
              </div>
            </div>

            {loadingEmails ? (
              <div className="px-4 py-4 text-xs text-[#52645A]">Loading...</div>
            ) : (
              authorizedEmails.map((item) => (
                <div key={item.email} className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1A2921] truncate">
                      {item.partnerName}
                    </p>
                    <p className="text-xs font-mono text-[#52645A] truncate">{item.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteEmailTarget(item)}
                    aria-label={`Remove ${item.email}`}
                    className="min-w-[36px] min-h-[36px] rounded-xl bg-white/75 border border-white/90 text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Change Password / PIN Modal */}
      {pinTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSavePin}
            className="w-full max-w-md glass-card rounded-3xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#143D2B]">
                  {lang === 'bn' ? 'পাসওয়ার্ড / পিন পরিবর্তন' : 'Change Password / PIN'}
                </h2>
                <p className="text-xs text-[#52645A]">{pinTarget.displayName}</p>
              </div>
              <button
                type="button"
                onClick={() => setPinTarget(null)}
                className="p-1.5 rounded-xl text-[#52645A] hover:bg-white/60 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isOwner && (
              <div>
                <label className="block text-xs font-medium text-[#52645A] mb-1">
                  {lang === 'bn' ? 'বর্তমান পাসওয়ার্ড / পিন' : 'Current Password / PIN'}
                </label>
                <input
                  type="password"
                  required
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  className="w-full min-h-[44px] rounded-2xl border border-white/85 bg-white/75 px-3.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#52645A] mb-1">
                {lang === 'bn' ? 'নতুন পাসওয়ার্ড / পিন (কমপক্ষে ৪ অক্ষর)' : 'New Password / PIN (min 4 chars)'}
              </label>
              <input
                type="password"
                required
                minLength={4}
                maxLength={32}
                value={nextPin}
                onChange={(e) => setNextPin(e.target.value)}
                className="w-full min-h-[44px] rounded-2xl border border-white/85 bg-white/75 px-3.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#52645A] mb-1">
                {lang === 'bn' ? 'নতুন পাসওয়ার্ড আবার লিখুন' : 'Confirm New Password / PIN'}
              </label>
              <input
                type="password"
                required
                minLength={4}
                maxLength={32}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                className="w-full min-h-[44px] rounded-2xl border border-white/85 bg-white/75 px-3.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#143D2B]/10">
              <button
                type="button"
                onClick={() => setPinTarget(null)}
                className="min-h-[42px] px-4 rounded-2xl bg-white/70 border border-white/85 text-sm font-medium text-[#1A2921] cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={savingPin}
                className="min-h-[42px] px-5 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {savingPin && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{lang === 'bn' ? 'সংরক্ষণ করুন' : 'Save'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Set Pattern Lock Modal — Clear single-step Draw + Explicit Save Pattern Button */}
      {patternTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm glass-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <GlassIcon icon={Grid3x3} tone="orange" size="sm" />
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-[#143D2B] truncate">
                    {lang === 'bn' ? 'প্যাটার্ন লক সেট করুন' : 'Set Pattern Lock'}
                  </h2>
                  <p className="text-xs text-[#52645A] truncate">{patternTarget.displayName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPatternTarget(null)}
                className="p-1.5 rounded-xl text-[#52645A] hover:bg-white/60 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex justify-center py-1">
              <PatternLock
                lang={lang}
                mode="setup"
                status={patternError ? 'error' : 'idle'}
                disabled={savingPattern}
                message={patternError}
                saveLabel={lang === 'bn' ? 'প্যাটার্ন সেভ করুন' : 'Save Pattern'}
                onComplete={handleSaveDrawnPattern}
                onReset={() => setPatternError(null)}
              />
            </div>

            {savingPattern && (
              <div className="flex items-center justify-center gap-2 text-xs text-[#52645A]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t.saving}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteEmailTarget)}
        title={lang === 'bn' ? 'ইমেইল অনুমোদন সরাবেন?' : 'Remove Gmail Access?'}
        description={deleteEmailTarget?.email || ''}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        onConfirm={handleConfirmDeleteEmail}
        onCancel={() => setDeleteEmailTarget(null)}
      />
    </div>
  );
}
