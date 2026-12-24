import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { getOrderItems, type Language, type PosOrder } from '@/src/types';
import { formatBDT, formatCount, formatDateDisplay } from '@/src/lib/dates';
import {
  getDisplayProductName,
  getOrderChannelLabel,
  getPaymentMethodLabel,
  useTranslations,
} from '@/src/lib/i18n';

interface OrderLabelModalProps {
  order: PosOrder | null;
  lang: Language;
  onClose: () => void;
}

type LabelSize = '58' | '80';

function formatOrderTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

function ThermalLabelCard({
  order,
  lang,
  size,
  id,
}: {
  order: PosOrder;
  lang: Language;
  size: LabelSize;
  id?: string;
}) {
  const t = useTranslations(lang);
  const shiftLabel = order.shift === 'afternoon' ? t.shiftShortAfternoon : t.shiftShortMorning;
  const channelLabel = getOrderChannelLabel(order.channel, lang);
  const paymentLabel = getPaymentMethodLabel(order.paymentMethod, lang);
  const orderItems = getOrderItems(order);
  const totalQty = order.totalQty || orderItems.reduce((s, i) => s + i.quantity, 0);
  const timeStr = order.createdAtMs ? formatOrderTime(order.createdAtMs) : '';

  return (
    <div
      id={id}
      className={`bg-white text-black font-sans border border-dashed border-neutral-800 mx-auto ${
        size === '58' ? 'label-58 w-[240px] p-3 text-[11px]' : 'label-80 w-[310px] p-4 text-[12px]'
      }`}
    >
      {/* Header */}
      <div className="flex flex-col items-center text-center border-b border-dashed border-neutral-700 pb-2 mb-2">
        <img
          src="/logo.png"
          alt="Deshi Aura"
          className={
            size === '58'
              ? 'w-10 h-10 rounded-lg mb-1 object-cover'
              : 'w-12 h-12 rounded-xl mb-1.5 object-cover'
          }
        />
        <p className="font-display font-bold text-sm leading-tight tracking-tight">
          Deshi Aura – Healthy Bites
        </p>
        <p className="text-[10px] text-neutral-700 mt-0.5">{t.brandSub}</p>
      </div>

      {/* Order Meta */}
      <div className="flex items-center justify-between font-mono text-[10px] border-b border-dashed border-neutral-400 pb-1.5 mb-2">
        <span className="font-bold">#{order.orderNumber}</span>
        <span>
          {formatDateDisplay(order.dateKey)}
          {timeStr ? ` · ${timeStr}` : ''}
        </span>
      </div>

      {/* Optional Customer Name Prominent at Top for Sticker Tag */}
      {(order.customerName || order.customerDetails) && (
        <div className="text-[10px] border-b border-dashed border-neutral-400 pb-1.5 mb-2 space-y-0.5">
          {order.customerName && (
            <p className="font-bold text-xs leading-tight">
              {order.customerName}
            </p>
          )}
          {order.customerDetails && (
            <p className="text-[10px] text-neutral-800 break-words">{order.customerDetails}</p>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-1.5 text-[9.5px] mb-2">
        <span className="px-1.5 py-0.5 border border-black font-bold uppercase tracking-wide">
          {shiftLabel}
        </span>
        <span className="px-1.5 py-0.5 border border-black font-bold uppercase tracking-wide">
          {channelLabel}
        </span>
        <span className="px-1.5 py-0.5 border border-black font-bold uppercase tracking-wide">
          {paymentLabel}
        </span>
      </div>

      {/* Itemized Products List */}
      <div className="border-t border-b border-dashed border-neutral-700 py-2 mb-2 space-y-2">
        {orderItems.map((item, idx) => {
          const displayName = getDisplayProductName(item, lang);
          const secondaryName = lang === 'bn' ? item.productName : item.productNameBn;
          return (
            <div key={`${item.productId}-${idx}`} className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold leading-snug">
                  {orderItems.length > 1 ? `${idx + 1}. ` : ''}
                  {displayName}
                </p>
                {secondaryName && secondaryName !== displayName && (
                  <p className="text-[9.5px] text-neutral-700">{secondaryName}</p>
                )}
                <p className="font-mono text-[10px] text-neutral-800 tabular-nums">
                  {formatCount(item.quantity)} × {formatBDT(item.unitPrice)}
                </p>
              </div>
              <p className="font-mono font-bold text-xs tabular-nums shrink-0 pt-0.5">
                {formatBDT(item.subtotal)}
              </p>
            </div>
          );
        })}
      </div>

      {/* Grand Total & Total Qty */}
      <div className="border-b border-dashed border-neutral-700 pb-2 mb-2 space-y-0.5">
        <div className="flex items-center justify-between text-[10px] text-neutral-800">
          <span>{lang === 'bn' ? 'মোট আইটেম' : 'Total Items'}</span>
          <span className="font-mono font-bold tabular-nums">
            {formatCount(totalQty)} {t.pieces}
          </span>
        </div>
        <div className="flex items-center justify-between font-bold text-sm">
          <span>{t.orderTotalLabel}</span>
          <span className="font-mono text-base tabular-nums">{formatBDT(order.subtotal)}</span>
        </div>
      </div>

      {/* Optional Order Note */}
      {order.notes && (
        <div className="text-[10px] border-b border-dashed border-neutral-400 pb-2 mb-2 break-words">
          <span className="font-bold">{lang === 'bn' ? 'নোট:' : 'Note:'}</span> {order.notes}
        </div>
      )}

      {/* Footer */}
      <div className="text-center text-[9px] text-neutral-700 space-y-0.5">
        <p className="font-medium text-black">{t.thankYouLabel}</p>
        <p>
          {t.recordedBy}: {order.partnerName}
        </p>
      </div>
    </div>
  );
}

export function OrderLabelModal({ order, lang, onClose }: OrderLabelModalProps) {
  const t = useTranslations(lang);
  const [size, setSize] = useState<LabelSize>('58');

  useEffect(() => {
    function handleAfterPrint() {
      document.body.classList.remove('printing-pos-label');
    }
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-pos-label');
    };
  }, []);

  if (!order) return null;

  function handlePrint() {
    document.body.classList.add('printing-pos-label');
    window.setTimeout(() => {
      window.print();
      window.setTimeout(() => {
        document.body.classList.remove('printing-pos-label');
      }, 600);
    }, 80);
  }

  return (
    <>
      <div
        className="pos-modal-chrome fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0E2419]/45 backdrop-blur-md"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md glass-card rounded-3xl overflow-hidden max-h-[90vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-4 border-b border-[#143D2B]/10 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#143D2B]">
                {t.previewLabel} · #{order.orderNumber}
              </h2>
              <p className="text-xs text-[#52645A]">
                {formatDateDisplay(order.dateKey)} · {getOrderChannelLabel(order.channel, lang)} ·{' '}
                {getPaymentMethodLabel(order.paymentMethod, lang)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="p-2 rounded-xl bg-white/70 text-[#52645A] hover:bg-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-5 pt-3.5 pb-2 flex items-center justify-center">
            <div className="inline-flex p-1 glass-seg rounded-2xl gap-1">
              <button
                type="button"
                onClick={() => setSize('58')}
                className={`min-h-[36px] px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  size === '58' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
                }`}
              >
                {t.labelSize58}
              </button>
              <button
                type="button"
                onClick={() => setSize('80')}
                className={`min-h-[36px] px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  size === '80' ? 'glass-seg-active text-[#143D2B]' : 'text-[#52645A]'
                }`}
              >
                {t.labelSize80}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 bg-[#EBF0EC]/65">
            <div className="shadow-md flex justify-center">
              <ThermalLabelCard order={order} lang={lang} size={size} />
            </div>
          </div>

          <div className="px-5 py-4 border-t border-[#143D2B]/10 flex items-center justify-end gap-2.5 bg-white/50">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-2xl bg-white/75 border border-white/85 text-xs font-semibold text-[#1A2921] hover:bg-white cursor-pointer"
            >
              {t.close}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[44px] px-5 rounded-2xl btn-3d-forest text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{t.printLabel}</span>
            </button>
          </div>
        </div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <div id="pos-label-print-portal">
            <ThermalLabelCard order={order} lang={lang} size={size} id="pos-thermal-label-root" />
          </div>,
          document.body,
        )}
    </>
  );
}
