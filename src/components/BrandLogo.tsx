import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  centered?: boolean;
}

export const BrandLogoMark: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
    <path
      d="M32 10L51 21V43L32 54L13 43V21L32 10Z"
      stroke="#FFFFFF"
      strokeWidth="3.4"
      strokeLinejoin="round"
    />
    <path
      d="M13 21L32 32L51 21M32 32V54"
      stroke="#FFFFFF"
      strokeOpacity="0.88"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M21 32L29 40L48 21"
      stroke="#30343B"
      strokeWidth="6.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M21 32L29 40L48 21"
      stroke="#E31B36"
      strokeWidth="4.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showSubtitle = false,
  centered = false,
}) => {
  const iconSizes = {
    sm: 'w-8 h-8 rounded-lg',
    md: 'w-10 h-10 rounded-xl',
    lg: 'w-14 h-14 rounded-2xl',
  };

  const markSizes = {
    sm: 'w-6 h-6',
    md: 'w-7 h-7',
    lg: 'w-10 h-10',
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl sm:text-[26px]',
  };

  return (
    <div
      className={`flex items-center gap-3 select-none shrink-0 ${
        centered ? 'justify-center' : ''
      }`}
    >
      <div
        className={`${iconSizes[size]} bg-[#30343B] border border-[#626A75] flex items-center justify-center shrink-0 shadow-inner`}
      >
        <BrandLogoMark className={markSizes[size]} />
      </div>
      <div className="min-w-0">
        <div
          className={`font-display font-extrabold tracking-tight whitespace-nowrap leading-none ${textSizes[size]}`}
        >
          <span className="text-white">SST </span>
          <span className="text-[#E31B36]">DATASTOCK</span>
        </div>
        {showSubtitle && (
          <p className="text-[11px] tracking-[0.18em] uppercase text-[#D3D6DB] mt-1 truncate">
            by <strong className="text-[#E31B36] font-extrabold">MOVELPRO</strong>
          </p>
        )}
      </div>
    </div>
  );
};
