import React, { useId } from 'react';

interface EduNovaLogoProps {
  className?: string;
}

/**
 * 3D layered blue/violet graduation cap emblem matching the EduNova brand mark.
 */
export const EduNovaLogo: React.FC<EduNovaLogoProps> = ({ className = 'w-9 h-9' }) => {
  const uid = useId().replace(/:/g, '');
  const topGrad = `edunovaTop_${uid}`;
  const baseGrad = `edunovaBase_${uid}`;
  const wingGrad = `edunovaWing_${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={topGrad} x1="8" y1="10" x2="56" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#9333ea" />
          <stop offset="52%" stopColor="#6316f5" />
          <stop offset="100%" stopColor="#3b82f6" />
        </linearGradient>
        <linearGradient id={baseGrad} x1="16" y1="31" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7c1ef5" />
          <stop offset="100%" stopColor="#4318d1" />
        </linearGradient>
        <linearGradient id={wingGrad} x1="10" y1="40" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="50%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
      </defs>

      {/* Open book / blue chevron base ribbon */}
      <path
        d="M11 37.5L32 49.5L53 37.5V43.8L32 56.5L11 43.8V37.5Z"
        fill={`url(#${wingGrad})`}
      />
      <path
        d="M11 37.5L32 49.5L53 37.5L47.5 34.4L32 43.2L16.5 34.4L11 37.5Z"
        fill="#60a5fa"
        fillOpacity="0.45"
      />

      {/* Cap crown */}
      <path
        d="M17.5 29.8V36.4C17.5 39.2 24 44 32 44C40 44 46.5 39.2 46.5 36.4V29.8L32 37.2L17.5 29.8Z"
        fill={`url(#${baseGrad})`}
      />

      {/* Cap diamond mortarboard */}
      <path
        d="M32 11L57 22.8L32 34.6L7 22.8L32 11Z"
        fill={`url(#${topGrad})`}
      />
      <path
        d="M32 13.6L52.2 22.8L32 32L11.8 22.8L32 13.6Z"
        stroke="#ffffff"
        strokeOpacity="0.34"
        strokeWidth="1.2"
      />

      {/* Center tassel button + golden cord accent */}
      <ellipse cx="32" cy="22.8" rx="3.2" ry="1.8" fill="#ffffff" fillOpacity="0.92" />
      <path
        d="M32 22.8C39.5 23.6 49.5 26 52.8 31.5V39.2"
        stroke="#ffd426"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="52.8" cy="40.5" r="2.6" fill="#ffd426" />
    </svg>
  );
};
