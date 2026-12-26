import { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Grid3x3,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  isSuperAdminPartner,
  type ActivePartnerSession,
  type ApprovalRequest,
  type Language,
  type PartnerDrawing,
  type PartnerProfile,
} from '@/src/types';
import { formatBDT } from '@/src/lib/dates';
import { buildPartnerDrawingSummary } from '@/src/lib/analytics';
import { verifySecret } from '@/src/lib/crypto';
import {
  approveSecurityRequest,
  clearPartnerPattern,
  createApprovalRequest,
  rejectSecurityRequest,
  updatePartnerPattern,
  updatePartnerPin,
} from '@/src/lib/salesService';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { useTranslations } from '@/src/lib/i18n';
import { PatternLock } from './PatternLock';
import { GlassIcon } from './GlassIcon';

interface PartnersViewProps {
  lang: Language;
  activePartner: ActivePartnerSession;
  partners: PartnerProfile[];
  drawings: PartnerDrawing[];
  approvalRequests: ApprovalRequest[];
  onRefreshPartners: () => Promise<void>;
  onRefreshProducts: () => Promise<void>;
  onRefreshApprovals: () => Promise<void>;
  onLockApp: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function formatReqTime(ms: number, lang: Language): string {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function PartnersView({
  lang,
  activePartner,
  partners,
  drawings,
  approvalRequests,
  onRefreshPartners,
  onRefreshProducts,
  onRefreshApprovals,
  onLockApp,
  onNotify,
}: PartnersViewProps) {
  const t = useTranslations(lang);
  const isOwner = isSuperAdminPartner(activePartner);

  // PIN change modal
  const [pinTarget, setPinTarget] = useState<PartnerProfile | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Pattern setup modal — requires current PIN verification for partners before drawing
  const [patternTarget, setPatternTarget] = useState<PartnerProfile | null>(null);
  const [patternPinVerified, setPatternPinVerified] = useState(false);
  const [patternCurrentPin, setPatternCurrentPin] = useState('');
  const [verifyingPatternPin, setVerifyingPatternPin] = useState(false);
  const [patternError, setPatternError] = useState<string | null>(null);
  const [savingPattern, setSavingPattern] = useState(false);

  // Pattern remove modal for partners (requires current PIN)
  const [removePatternTarget, setRemovePatternTarget] = useState<PartnerProfile | null>(null);
  const [removePatternPin, setRemovePatternPin] = useState('');
  const [removingPattern, setRemovingPattern] = useState(false);

  // Approval processing
  const [processingReqId, setProcessingReqId] = useState<string | null>(null);

  const drawingTotals = useMemo(() => {
    const summary = buildPartnerDrawingSummary(drawings);
    return new Map(summary.map((s) => [s.partnerId, s.amount]));
  }, [drawings]);

  const pendingApprovals = useMemo(
    () => approvalRequests.filter((r) => r.status === 'pending'),
    [approvalRequests],
  );

  const recentDecisions = useMemo(
    () => approvalRequests.filter((r) => r.status !== 'pending').slice(0, 8),
    [approvalRequests],
  );

  const myRequests = useMemo(
    () =>
      approvalRequests
        .filter((r) => r.requestedByPartnerId === activePartner.partnerId)
        .slice(0, 8),
    [approvalRequests, activePartner.partnerId],
  );

  const canManagePartner = (p: PartnerProfile) =>
    isOwner || p.partnerId === activePartner.partnerId;

  function openPatternModal(partner: PartnerProfile) {
    setPatternTarget(partner);
    setPatternError(null);
    setPatternCurrentPin('');
    setPatternPinVerified(isOwner);
  }

  async function handleVerifyCurrentPinForPattern(e: React.FormEvent) {
    e.preventDefault();
    if (!patternTarget) return;
    setVerifyingPatternPin(true);
    setPatternError(null);
    try {
      const ok = await verifySecret(
        patternCurrentPin.trim(),
        patternTarget.pinSalt,
        patternTarget.pinHash,
      );
      if (!ok) {
        setPatternError(
          lang === 'bn'
            ? 'বর্তমান পাসওয়ার্ড/পিন সঠিক নয়।'
            : 'Current Password/PIN is incorrect.',
        );
        return;
      }
      setPatternPinVerified(true);
      setPatternCurrentPin('');
    } catch (err) {
      setPatternError(extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setVerifyingPatternPin(false);
    }
  }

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
        await createApprovalRequest({
          type: 'pin_change',
          targetPartnerId: pinTarget.partnerId,
          targetPartnerName: pinTarget.displayName,
          requestedBy: activePartner,
          summaryEn: `Password/PIN change requested for ${pinTarget.displayName}`,
          summaryBn: `${pinTarget.displayName}-এর পাসওয়ার্ড/পিন পরিবর্তনের অনুরোধ`,
          newPinPlain: nextPin.trim(),
        });
        await onRefreshApprovals();
        setPinTarget(null);
        setCurrentPin('');
        setNextPin('');
        setConfirmPin('');
        onNotify('success', t.approvalSentNotice);
        return;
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
      if (!isOwner) {
        await createApprovalRequest({
          type: 'pattern_set',
          targetPartnerId: patternTarget.partnerId,
          targetPartnerName: patternTarget.displayName,
          requestedBy: activePartner,
          summaryEn: `${patternTarget.hasPattern ? 'Update' : 'Set'} pattern lock for ${patternTarget.displayName}`,
          summaryBn: `${patternTarget.displayName}-এর প্যাটার্ন লক ${patternTarget.hasPattern ? 'পরিবর্তনের' : 'সেট করার'} অনুরোধ`,
          newPatternNodes: nodes,
        });
        await onRefreshApprovals();
        setPatternTarget(null);
        setPatternPinVerified(false);
        onNotify('success', t.approvalSentNotice);
        return;
      }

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

  async function handleRemovePatternDirect(partner: PartnerProfile) {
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

  async function handleConfirmRemovePatternPartner(e: React.FormEvent) {
    e.preventDefault();
    if (!removePatternTarget) return;
    setRemovingPattern(true);
    try {
      const ok = await verifySecret(
        removePatternPin.trim(),
        removePatternTarget.pinSalt,
        removePatternTarget.pinHash,
      );
      if (!ok) {
        onNotify(
          'error',
          lang === 'bn' ? 'বর্তমান পাসওয়ার্ড সঠিক নয়।' : 'Current password is incorrect.',
        );
        setRemovingPattern(false);
        return;
      }
      await createApprovalRequest({
        type: 'pattern_clear',
        targetPartnerId: removePatternTarget.partnerId,
        targetPartnerName: removePatternTarget.displayName,
        requestedBy: activePartner,
        summaryEn: `Remove pattern lock for ${removePatternTarget.displayName}`,
        summaryBn: `${removePatternTarget.displayName}-এর প্যাটার্ন লক সরানোর অনুরোধ`,
      });
      await onRefreshApprovals();
      setRemovePatternTarget(null);
      setRemovePatternPin('');
      onNotify('success', t.approvalSentNotice);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setRemovingPattern(false);
    }
  }

  async function handleApproveRequest(req: ApprovalRequest) {
    if (!isOwner) return;
    setProcessingReqId(req.id);
    try {
      await approveSecurityRequest(req, activePartner);
      await Promise.all([onRefreshApprovals(), onRefreshPartners(), onRefreshProducts()]);
      onNotify('success', t.approvalApprovedNotice);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setProcessingReqId(null);
    }
  }

  async function handleRejectRequest(req: ApprovalRequest) {
    if (!isOwner) return;
    setProcessingReqId(req.id);
    try {
      await rejectSecurityRequest(req, activePartner);
      await onRefreshApprovals();
      onNotify('success', t.approvalRejectedNotice);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setProcessingReqId(null);
    }
  }

  const renderStatusBadge = (status: ApprovalRequest['status']) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
          <Check className="w-3 h-3" />
          {t.approvalApprovedLabel}
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[11px] font-semibold">
          <X className="w-3 h-3" />
          {t.approvalRejectedLabel}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
        <Clock className="w-3 h-3" />
        {t.approvalPendingLabel}
      </span>
    );
  };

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

      {/* SUPER ADMIN: Pending Approvals Queue */}
      {isOwner && (
        <section className="glass-card rounded-3xl p-5 sm:p-6 space-y-4 border-2 border-[#D96B27]/20">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <GlassIcon icon={ShieldCheck} tone={pendingApprovals.length > 0 ? 'orange' : 'emerald'} size="md" />
              <div>
                <h2 className="font-display text-lg font-bold text-[#143D2B]">
                  {t.approvalsTitle}
                  {pendingApprovals.length > 0 && (
                    <span className="ml-2 inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#D96B27] text-white text-xs font-bold align-middle">
                      {pendingApprovals.length}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-[#52645A] mt-0.5 leading-relaxed">
                  {t.approvalsSubtitle}
                </p>
              </div>
            </div>
          </div>

          {pendingApprovals.length === 0 ? (
            <div className="rounded-2xl bg-white/55 border border-white/80 px-4 py-5 text-center text-xs font-medium text-[#52645A]">
              {t.noPendingApprovals}
            </div>
          ) : (
            <div className="space-y-2.5">
              {pendingApprovals.map((req) => {
                const busy = processingReqId === req.id;
                return (
                  <div
                    key={req.id}
                    className="rounded-2xl bg-white/80 border border-amber-200/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#143D2B]">
                          {lang === 'bn' ? req.summaryBn : req.summaryEn}
                        </span>
                        {renderStatusBadge(req.status)}
                      </div>
                      <p className="text-xs text-[#52645A]">
                        {lang === 'bn' ? 'অনুরোধকারী' : 'Requested by'}:{' '}
                        <span className="font-semibold text-[#1A2921]">{req.requestedByName}</span>
                        {' · '}
                        {formatReqTime(req.createdAtMs, lang)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleApproveRequest(req)}
                        className="min-h-[40px] px-4 rounded-xl btn-3d-forest text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>{t.approveBtn}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRejectRequest(req)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-white border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{t.rejectBtn}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {recentDecisions.length > 0 && (
            <div className="pt-2 border-t border-[#143D2B]/10 space-y-2">
              <p className="text-[11px] font-semibold text-[#52645A]">
                {lang === 'bn' ? 'সাম্প্রতিক সিদ্ধান্ত' : 'Recent Decisions'}
              </p>
              <div className="divide-y divide-[#143D2B]/8 rounded-2xl bg-white/50 border border-white/80 overflow-hidden">
                {recentDecisions.map((req) => (
                  <div
                    key={req.id}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#1A2921] truncate">
                        {lang === 'bn' ? req.summaryBn : req.summaryEn}
                      </p>
                      <p className="text-[11px] text-[#52645A]">
                        {req.requestedByName} · {formatReqTime(req.decidedAtMs || req.createdAtMs, lang)}
                      </p>
                    </div>
                    {renderStatusBadge(req.status)}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Partner notice when logged in as Rumman / Liza */}
      {!isOwner && (
        <section className="glass-card rounded-2xl px-4 py-3.5 flex items-center gap-3">
          <GlassIcon icon={Clock} tone="amber" size="sm" />
          <p className="text-xs sm:text-sm font-medium text-[#143D2B]">
            {lang === 'bn'
              ? 'পাসওয়ার্ড, প্যাটার্ন লক বা পণ্য তালিকায় যেকোনো পরিবর্তন সাকিবুল ইসলাম সাব্বির অ্যাপ্রুভ করার পরই কার্যকর হবে।'
              : 'Any Password/PIN, Pattern Lock, or product changes you submit will take effect after Sakibul Islam Sabbir approves them.'}
          </p>
        </section>
      )}

      {/* 3 Partner Glass Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {partners.map((partner) => {
          const isMe = partner.partnerId === activePartner.partnerId;
          const isPartnerSA = isSuperAdminPartner(partner);
          const canEdit = canManagePartner(partner) && !isPartnerSA;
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
                    <h2 className="font-display text-base font-bold text-[#143D2B] truncate min-w-0">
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
                      {lang === 'bn' ? 'লগইন পদ্ধতি' : 'Login Method'}
                    </p>
                    <p className="text-xs font-semibold text-[#143D2B] mt-0.5">
                      {isPartnerSA
                        ? lang === 'bn'
                          ? 'Google সাইন ইন'
                          : 'Google Sign-In'
                        : partner.hasPattern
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
                      onClick={() => openPatternModal(partner)}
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
                        onClick={() => {
                          if (isOwner) {
                            handleRemovePatternDirect(partner);
                          } else {
                            setRemovePatternTarget(partner);
                            setRemovePatternPin('');
                          }
                        }}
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

      {/* Partner's own submitted requests */}
      {!isOwner && myRequests.length > 0 && (
        <section className="glass-card rounded-3xl p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-[#143D2B]">
            {lang === 'bn' ? 'আমার পাঠানো অনুরোধসমূহ' : 'My Submitted Requests'}
          </h2>
          <div className="divide-y divide-[#143D2B]/10 rounded-2xl bg-white/60 border border-white/80 overflow-hidden">
            {myRequests.map((req) => (
              <div
                key={req.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#1A2921] truncate">
                    {lang === 'bn' ? req.summaryBn : req.summaryEn}
                  </p>
                  <p className="text-[11px] text-[#52645A]">
                    {formatReqTime(req.createdAtMs, lang)}
                  </p>
                </div>
                {renderStatusBadge(req.status)}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Sole Super Admin Google OAuth info (visible ONLY to Super Admin) */}
      {isOwner && (
        <section className="glass-card rounded-3xl p-5 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <GlassIcon icon={Mail} tone="sky" size="md" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#143D2B]">
                {t.superAdminGoogleTitle}
              </h2>
              <p className="text-xs text-[#52645A] mt-0.5 leading-relaxed">
                {t.superAdminGoogleDesc}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-white/65 border border-white/85 px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#143D2B] truncate">
                Sakibul Islam Sabbir
              </p>
              <p className="text-xs font-mono text-[#52645A] truncate">
                {BOOTSTRAPPED_OWNER_EMAIL}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'একমাত্র Google অ্যাডমিন' : 'Sole Google Admin'}
            </span>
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
              <>
                <p className="text-[11px] font-medium text-amber-900 bg-amber-50/90 border border-amber-200 rounded-xl px-3 py-2">
                  {lang === 'bn'
                    ? 'সাকিবুল ইসলাম সাব্বির অ্যাপ্রুভ করার পর নতুন পাসওয়ার্ডটি চালু হবে।'
                    : 'The new Password/PIN will activate after Sakibul Islam Sabbir approves it.'}
                </p>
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
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-[#52645A] mb-1">
                {lang === 'bn'
                  ? 'নতুন পাসওয়ার্ড / পিন (কমপক্ষে ৪ অক্ষর)'
                  : 'New Password / PIN (min 4 chars)'}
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
                <span>
                  {isOwner
                    ? lang === 'bn'
                      ? 'সংরক্ষণ করুন'
                      : 'Save'
                    : lang === 'bn'
                      ? 'অ্যাপ্রুভালের জন্য পাঠান'
                      : 'Submit for Approval'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Set / Update Pattern Lock Modal (requires current PIN first for partners) */}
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

            {!patternPinVerified ? (
              <form onSubmit={handleVerifyCurrentPinForPattern} className="space-y-4">
                <p className="text-xs text-[#52645A] leading-relaxed">
                  {lang === 'bn'
                    ? 'প্যাটার্ন লক সেট বা পরিবর্তন করার আগে আপনার বর্তমান পাসওয়ার্ড/পিন যাচাই করুন।'
                    : 'Verify your current Password/PIN before setting or changing your pattern lock.'}
                </p>
                <div>
                  <label className="block text-xs font-medium text-[#52645A] mb-1">
                    {lang === 'bn' ? 'বর্তমান পাসওয়ার্ড / পিন' : 'Current Password / PIN'}
                  </label>
                  <input
                    type="password"
                    required
                    autoFocus
                    value={patternCurrentPin}
                    onChange={(e) => {
                      setPatternCurrentPin(e.target.value);
                      if (patternError) setPatternError(null);
                    }}
                    className="w-full min-h-[44px] rounded-2xl border border-white/85 bg-white/75 px-3.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
                  />
                </div>
                {patternError && (
                  <p className="text-xs font-medium text-red-700">{patternError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPatternTarget(null)}
                    className="min-h-[42px] px-4 rounded-2xl bg-white/70 border border-white/85 text-sm font-medium text-[#1A2921] cursor-pointer"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={verifyingPatternPin || !patternCurrentPin.trim()}
                    className="min-h-[42px] px-5 rounded-2xl btn-3d-forest text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {verifyingPatternPin && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{lang === 'bn' ? 'যাচাই করুন' : 'Verify'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <>
                {!isOwner && (
                  <p className="text-[11px] font-medium text-amber-900 bg-amber-50/90 border border-amber-200 rounded-xl px-3 py-2">
                    {lang === 'bn'
                      ? 'প্যাটার্নটি সেভ করলে সাকিবুল ইসলাম সাব্বিরের অ্যাপ্রুভালের জন্য পাঠানো হবে।'
                      : 'Saving will send this pattern to Sakibul Islam Sabbir for approval.'}
                  </p>
                )}
                <div className="flex justify-center py-1">
                  <PatternLock
                    lang={lang}
                    mode="setup"
                    status={patternError ? 'error' : 'idle'}
                    disabled={savingPattern}
                    message={patternError}
                    saveLabel={
                      isOwner
                        ? lang === 'bn'
                          ? 'প্যাটার্ন সেভ করুন'
                          : 'Save Pattern'
                        : lang === 'bn'
                          ? 'অ্যাপ্রুভালের জন্য পাঠান'
                          : 'Submit for Approval'
                    }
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
              </>
            )}
          </div>
        </div>
      )}

      {/* Remove Pattern Modal for partners (requires current PIN + approval) */}
      {removePatternTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmRemovePatternPartner}
            className="w-full max-w-sm glass-card rounded-3xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#143D2B]">
                {lang === 'bn' ? 'প্যাটার্ন লক সরানোর অনুরোধ' : 'Request Pattern Removal'}
              </h2>
              <button
                type="button"
                onClick={() => setRemovePatternTarget(null)}
                className="p-1.5 rounded-xl text-[#52645A] hover:bg-white/60 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#52645A] leading-relaxed">
              {lang === 'bn'
                ? 'বর্তমান পাসওয়ার্ড/পিন দিন। অনুরোধটি সাকিবুল ইসলাম সাব্বির অ্যাপ্রুভ করলে প্যাটার্নটি মুছে যাবে।'
                : 'Enter your current Password/PIN. Your pattern will be removed once Sakibul Islam Sabbir approves.'}
            </p>
            <input
              type="password"
              required
              autoFocus
              value={removePatternPin}
              onChange={(e) => setRemovePatternPin(e.target.value)}
              placeholder={lang === 'bn' ? 'বর্তমান পাসওয়ার্ড / পিন' : 'Current Password / PIN'}
              className="w-full min-h-[44px] rounded-2xl border border-white/85 bg-white/75 px-3.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRemovePatternTarget(null)}
                className="min-h-[42px] px-4 rounded-2xl bg-white/70 border border-white/85 text-sm font-medium text-[#1A2921] cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={removingPattern || !removePatternPin.trim()}
                className="min-h-[42px] px-4 rounded-2xl btn-3d-orange text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {removingPattern && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{lang === 'bn' ? 'অনুরোধ পাঠান' : 'Submit Request'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
