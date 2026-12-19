import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Custom inline SVG icons matched to Lucide's 24x24 grid and 1.9 stroke weight
 * so category badges share the exact line thickness and crispness as the rest of the UI.
 */
export function PipeElbowIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Top/right horizontal collar */}
      <rect x="15" y="4" width="5" height="9" rx="1.4" />
      {/* Bottom vertical collar */}
      <rect x="4" y="15" width="9" height="5" rx="1.4" />
      {/* Outer 90-degree elbow curve */}
      <path d="M5.5 15V12C5.5 7.86 8.86 4.5 13 4.5H15" />
      {/* Inner 90-degree elbow curve */}
      <path d="M11.5 15V13.5C11.5 12.12 12.62 11 14 11H15" />
    </svg>
  );
}

export function WaterTankIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Top lid cap */}
      <ellipse cx="12" cy="5.5" rx="2.5" ry="1.2" />
      {/* Main tank top rim */}
      <ellipse cx="12" cy="7.5" rx="7" ry="2.5" />
      {/* Tank side walls & flat-curved base */}
      <path d="M5 7.5V18.5C5 19.88 8.13 21 12 21C15.87 21 19 19.88 19 18.5V7.5" />
      {/* Horizontal structural ribs */}
      <path d="M5 12.2C5 13.58 8.13 14.7 12 14.7C15.87 14.7 19 13.58 19 12.2" />
      <path d="M5 15.8C5 17.18 8.13 18.3 12 18.3C15.87 18.3 19 17.18 19 15.8" />
    </svg>
  );
}

export function FlushTankIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Cistern lid */}
      <path d="M4.5 6.5C4.5 5.4 5.4 4.5 6.5 4.5H17.5C18.6 4.5 19.5 5.4 19.5 6.5V8H4.5V6.5Z" />
      {/* Top push button */}
      <path d="M10.5 4.5V3.5H13.5V4.5" />
      {/* Cistern tank body */}
      <path d="M5.5 8L6.2 15.8C6.32 17.04 7.36 18 8.6 18H15.4C16.64 18 17.68 17.04 17.8 15.8L18.5 8" />
      {/* Side flush handle */}
      <circle cx="15" cy="11.5" r="1" />
      <path d="M16 11.5H19.5" />
      {/* Bottom outlet pipe */}
      <path d="M10.2 18V21H13.8V18" />
    </svg>
  );
}
