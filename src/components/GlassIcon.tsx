import type { LucideIcon } from 'lucide-react';

export type GlassIconTone =
  | 'forest'
  | 'orange'
  | 'crimson'
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'violet'
  | 'slate'
  | 'frost';

interface GlassIconProps {
  icon: LucideIcon;
  tone?: GlassIconTone;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<GlassIconProps['size']>, { box: string; icon: string }> = {
  xs: { box: 'w-7 h-7 rounded-[9px]', icon: 'w-3.5 h-3.5' },
  sm: { box: 'w-8 h-8 rounded-[10px]', icon: 'w-4 h-4' },
  md: { box: 'w-10 h-10 rounded-[13px]', icon: 'w-5 h-5' },
  lg: { box: 'w-12 h-12 rounded-[16px]', icon: 'w-6 h-6' },
  xl: { box: 'w-14 h-14 rounded-[18px]', icon: 'w-7 h-7' },
};

const TONE_CLASSES: Record<GlassIconTone, string> = {
  forest:
    'bg-gradient-to-br from-[#2B7A57] via-[#174A34] to-[#0E2E20] text-white shadow-[0_8px_18px_-6px_rgba(20,61,43,0.58),inset_0_1px_1px_rgba(255,255,255,0.45),inset_0_-2px_4px_rgba(0,0,0,0.22)] border border-white/25',
  orange:
    'bg-gradient-to-br from-[#F59E56] via-[#D96B27] to-[#A94610] text-white shadow-[0_8px_18px_-6px_rgba(217,107,39,0.58),inset_0_1px_1px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.2)] border border-white/30',
  crimson:
    'bg-gradient-to-br from-[#F17171] via-[#C93030] to-[#8F1919] text-white shadow-[0_8px_18px_-6px_rgba(185,28,28,0.52),inset_0_1px_1px_rgba(255,255,255,0.45),inset_0_-2px_4px_rgba(0,0,0,0.22)] border border-white/25',
  amber:
    'bg-gradient-to-br from-[#FCD36A] via-[#E89B21] to-[#B86A08] text-white shadow-[0_8px_18px_-6px_rgba(217,140,22,0.52),inset_0_1px_1px_rgba(255,255,255,0.58),inset_0_-2px_4px_rgba(0,0,0,0.18)] border border-white/35',
  emerald:
    'bg-gradient-to-br from-[#4FD19B] via-[#1A9A6B] to-[#0D6B4A] text-white shadow-[0_8px_18px_-6px_rgba(16,138,94,0.5),inset_0_1px_1px_rgba(255,255,255,0.52),inset_0_-2px_4px_rgba(0,0,0,0.2)] border border-white/30',
  sky:
    'bg-gradient-to-br from-[#64B5F6] via-[#2B7DE9] to-[#174FA3] text-white shadow-[0_8px_18px_-6px_rgba(43,125,233,0.48),inset_0_1px_1px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.2)] border border-white/30',
  violet:
    'bg-gradient-to-br from-[#A78BFA] via-[#7148D8] to-[#4A26A3] text-white shadow-[0_8px_18px_-6px_rgba(113,72,216,0.48),inset_0_1px_1px_rgba(255,255,255,0.48),inset_0_-2px_4px_rgba(0,0,0,0.22)] border border-white/30',
  slate:
    'bg-gradient-to-br from-[#FFFFFF] via-[#F2F4F2] to-[#DCE2DD] text-[#143D2B] shadow-[0_6px_14px_-5px_rgba(20,61,43,0.22),inset_0_1.5px_1px_rgba(255,255,255,0.95),inset_0_-2px_3px_rgba(20,61,43,0.08)] border border-white/85',
  frost:
    'bg-white/22 backdrop-blur-md text-white shadow-[0_8px_18px_-6px_rgba(0,0,0,0.25),inset_0_1px_1px_rgba(255,255,255,0.55),inset_0_-1px_2px_rgba(0,0,0,0.12)] border border-white/35',
};

/**
 * Tactile 3D translucent Apple-style squircle icon badge with top specular dome sheen.
 */
export function GlassIcon({
  icon: Icon,
  tone = 'forest',
  size = 'md',
  className = '',
}: GlassIconProps) {
  const s = SIZE_CLASSES[size];
  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 overflow-hidden select-none ${s.box} ${TONE_CLASSES[tone]} ${className}`}
      aria-hidden="true"
    >
      {/* Top glossy glass reflection dome */}
      <span className="pointer-events-none absolute inset-x-[2px] top-[1px] h-[46%] rounded-t-[inherit] rounded-b-[100%] bg-gradient-to-b from-white/52 via-white/18 to-transparent" />
      <Icon
        className={`relative z-10 ${s.icon} drop-shadow-[0_1px_1.5px_rgba(0,0,0,0.22)]`}
        strokeWidth={2.2}
      />
    </span>
  );
}
