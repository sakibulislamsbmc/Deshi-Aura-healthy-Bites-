interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-8 h-8 rounded-[10px]',
  sm: 'w-9 h-9 rounded-[11px]',
  md: 'w-10 h-10 rounded-[13px]',
  lg: 'w-14 h-14 rounded-[18px]',
  xl: 'w-20 h-20 rounded-[24px]',
};

/**
 * Custom Deshi Aura – Healthy Bites brand emblem inside a glossy Apple-style 3D squircle frame.
 */
export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  return (
    <span
      className={`relative inline-flex shrink-0 overflow-hidden bg-[#14412C] border border-white/40 shadow-[0_8px_18px_-6px_rgba(20,65,44,0.55),inset_0_1px_1px_rgba(255,255,255,0.4)] ${SIZE_MAP[size]} ${className}`}
    >
      <img
        src="/logo.png"
        alt="Deshi Aura – Healthy Bites"
        className="w-full h-full object-cover"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[38%] bg-gradient-to-b from-white/22 to-transparent"
      />
    </span>
  );
}
