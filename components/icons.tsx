import type { SVGProps } from "react";
import type { MealCategory } from "../lib/nutrition-model";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const base = (size = 20, props: IconProps = {}) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true as const,
  ...props,
});

export function McpBrandMark({ size = 24, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true" {...props}>
      <rect x="22" y="20" width="38" height="38" rx="12" fill="#F97316" fillOpacity="0.85" transform="rotate(15 22 20)" />
      <rect x="36" y="32" width="40" height="40" rx="14" fill="#6366F1" fillOpacity="0.9" />
      <path d="M44 47h16M44 57h10" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />
    </svg>
  );
}

export function HomeRingIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="12" r="8.5" opacity="0.28" />
      <path d="M12 3.5a8.5 8.5 0 1 1-6.9 13.45" />
      <path d="M8.5 12.5 11 10l2.2 2.2 2.8-3.2" />
    </svg>
  );
}

export function NutritionBowlIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M4 12h16a8 8 0 0 1-16 0Z" />
      <path d="M8 19.5h8" />
      <path d="M9.5 7.5c0-1.2.9-2 .9-3" />
      <path d="M14.5 7.5c0-1.2.9-2 .9-3" />
    </svg>
  );
}

export function MeasurementsCaliperIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="4" y="4" width="16" height="6" rx="2" />
      <path d="M8 10v2M12 10v3M16 10v2" />
      <path d="M6 15.5h12" />
      <path d="M6 15.5l2.5-2M6 15.5l2.5 2M18 15.5l-2.5-2M18 15.5l-2.5 2" />
    </svg>
  );
}

export function SettingsSlidersIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M4 7h9M17 7h3" />
      <circle cx="15" cy="7" r="2" />
      <path d="M4 17h3M11 17h9" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

export function FlameBurnIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M12 3c2.8 3.2 5 5.8 5 9.2a5 5 0 1 1-10 0c0-2.1 1.1-4.1 2.4-5.7.2 1.6 1 2.5 2.1 2.9-.5-2-.2-4.2.5-6.4Z" />
    </svg>
  );
}

export function FootstepsIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M8.5 13c-1.5 0-2.5-1.4-2.5-3.4C6 7.4 7.2 5.5 8.8 5.5S11 7.2 11 9.5c0 2-1 3.5-2.5 3.5Z" />
      <path d="M7.3 15.5h2.4c.5 1.3 0 2.5-1.2 2.5s-1.7-1.2-1.2-2.5Z" />
      <path d="M15.5 15c-1.5 0-2.5-1.4-2.5-3.4 0-2.2 1.2-4.1 2.8-4.1S18 9.2 18 11.5c0 2-1 3.5-2.5 3.5Z" />
      <path d="M14.3 17.5h2.4c.5 1.3 0 2.5-1.2 2.5s-1.7-1.2-1.2-2.5Z" />
    </svg>
  );
}

export function ScaleWeighedIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M8.5 11.5a4.5 4.5 0 0 1 7 0" />
      <path d="M12 12l2-2.5" />
    </svg>
  );
}

export function WeightScaleIcon({ size = 17, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
      <path d="M8 9.5a4.5 4.5 0 0 1 8 0" />
      <path d="m12 10 1.8-2.2" />
      <path d="M7.5 16.5h9" opacity="0.45" />
    </svg>
  );
}

export function SparklePhotoIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="3.5" y="6" width="17" height="13" rx="3" />
      <circle cx="12" cy="12.5" r="2.8" />
      <path d="M9 6l1.2-2h3.6L15 6" />
    </svg>
  );
}

export function FitbitPulseIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M3 12h3.5l2.2-5 3.6 10 2.4-5H21" />
    </svg>
  );
}

export function TwoWaySyncIcon({ size = 17, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M7 16V4m0 0L4 7m3-3 3 3" />
      <path d="M17 8v12m0 0-3-3m3 3 3-3" />
    </svg>
  );
}

export function CheckRingIcon({ size = 17, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.2 2.3 2.3 4.7-5" />
    </svg>
  );
}

export function SunThemeIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

export function MoonThemeIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.8 6.8 0 0 0 10.7 10.7Z" />
    </svg>
  );
}

export function MealCategoryIcon({ category, size = 16 }: { category: MealCategory; size?: number }) {
  switch (category) {
    case "breakfast":
      return (
        <svg {...base(size)}>
          <path d="M4 17h16" />
          <path d="M6.5 17a5.5 5.5 0 0 1 11 0" />
          <path d="M12 5v2.5M6.2 8.2l1.6 1.6M17.8 8.2l-1.6 1.6" />
        </svg>
      );
    case "lunch":
      return (
        <svg {...base(size)}>
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="3" opacity="0.45" />
        </svg>
      );
    case "dinner":
      return (
        <svg {...base(size)}>
          <path d="M5 13h14a7 7 0 0 1-14 0Z" />
          <path d="M9 19.5h6M9.5 8.5l.8-2M14 8.5l.8-2" />
        </svg>
      );
    case "drinks":
      return (
        <svg {...base(size)}>
          <path d="M7 7h9v7.5a4.5 4.5 0 0 1-9 0V7Z" />
          <path d="M16 9h2a2 2 0 0 1 0 4h-2" />
          <path d="M6 20h11" />
        </svg>
      );
    case "snacks":
    default:
      return (
        <svg {...base(size)}>
          <path d="M12 4.5c2.2-1.5 5-.2 5 2.7 0 4-2.8 11.3-5 11.3S7 11.2 7 7.2c0-2.9 2.8-4.2 5-2.7Z" />
          <path d="M12 4.5V2.5" />
        </svg>
      );
  }
}

export function BevelSegmentedRing({
  pct,
  overTarget,
  size = 138,
}: {
  pct: number;
  overTarget?: boolean;
  size?: number;
}) {
  const ticks = 40;
  const activeCount = Math.round((Math.min(100, Math.max(0, pct)) / 100) * ticks);
  const cx = 68;
  const cy = 68;
  const rInner = 50;
  const rOuter = 61;

  return (
    <svg width={size} height={size} viewBox="0 0 136 136" aria-hidden="true" style={{ display: "block" }}>
      {Array.from({ length: ticks }, (_, i) => {
        const angle = ((i / ticks) * 360 - 90) * (Math.PI / 180);
        const x1 = cx + rInner * Math.cos(angle);
        const y1 = cy + rInner * Math.sin(angle);
        const x2 = cx + rOuter * Math.cos(angle);
        const y2 = cy + rOuter * Math.sin(angle);
        const isLit = i < activeCount;
        return (
          <line
            key={i}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={isLit ? (overTarget ? "var(--danger-fg)" : "var(--accent)") : "var(--track)"}
            strokeWidth={3.1}
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

export function BevelDotGauge({ pct, color }: { pct: number; color: string }) {
  const cols = 5;
  const rows = 4;
  const total = cols * rows;
  const filled = Math.round((Math.min(100, Math.max(0, pct)) / 100) * total);

  return (
    <svg width="46" height="36" viewBox="0 0 46 36" aria-hidden="true" style={{ flexShrink: 0 }}>
      {Array.from({ length: total }, (_, idx) => {
        const col = Math.floor(idx / rows);
        const rowFromBottom = idx % rows;
        const row = rows - 1 - rowFromBottom;
        const lit = idx < filled;
        return (
          <circle
            key={idx}
            cx={5 + col * 9}
            cy={5 + row * 8.5}
            r={3}
            fill={lit ? color : "var(--track)"}
          />
        );
      })}
    </svg>
  );
}

export function AppleHealthIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#FFFFFF" stroke="rgba(15,23,42,0.08)" strokeWidth="1" />
      <path
        d="M15.4 7.4c-1.15 0-2.05.62-2.4 1.33-.35-.71-1.25-1.33-2.4-1.33-1.66 0-2.85 1.32-2.85 3.04 0 2.58 3.24 4.89 4.86 6.08.23.17.55.17.78 0 1.62-1.19 4.86-3.5 4.86-6.08 0-1.72-1.19-3.04-2.85-3.04Z"
        fill="#F43F5E"
      />
    </svg>
  );
}

export function FitbitBrandIcon({ size = 22, ...props }: IconProps) {
  const dots: [number, number, number][] = [
    [6, 12, 1.35],
    [9.3, 9.2, 1.45],
    [9.3, 12, 1.45],
    [9.3, 14.8, 1.45],
    [12.8, 6.6, 1.6],
    [12.8, 9.3, 1.6],
    [12.8, 12, 1.6],
    [12.8, 14.7, 1.6],
    [12.8, 17.4, 1.6],
    [16.5, 9.2, 1.75],
    [16.5, 12, 1.75],
    [16.5, 14.8, 1.75],
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      {dots.map(([cx, cy, r], i) => (
        <circle key={i} cx={cx} cy={cy} r={r} fill="#0D9488" />
      ))}
    </svg>
  );
}

export function GarminBrandIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M12 4.5 20.5 18.5H3.5L12 4.5Z" fill="#0EA5E9" />
      <path d="M12 9.4 16.4 16.7H7.6L12 9.4Z" fill="#0369A1" opacity="0.35" />
    </svg>
  );
}

export function HealthConnectIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 20.2s-7-4.55-7-9.6A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 7 3.1c0 5.05-7 9.6-7 9.6Z"
        fill="#10B981"
        fillOpacity="0.18"
        stroke="#10B981"
        strokeWidth="1.9"
      />
      <path d="M8.5 12h2l1.2-2.2 1.6 4.1 1.2-1.9h1.5" stroke="#059669" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ManualTdeeIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12.3 3.2c2.8 3.2 5.2 5.9 5.2 9.4a5.5 5.5 0 1 1-11 0c0-2.2 1.15-4.3 2.55-5.9.22 1.7 1.05 2.65 2.2 3.05-.52-2.1-.18-4.35 1.05-6.55Z"
        fill="#F59E0B"
        fillOpacity="0.22"
        stroke="#D97706"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GoogleHealthBrandIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#FFFFFF" stroke="rgba(15,23,42,0.08)" strokeWidth="1" />
      <path d="M12 18.2s-5.8-3.8-5.8-7.9A3.45 3.45 0 0 1 12 7.8V18.2Z" fill="#EA4335" />
      <path d="M12 18.2s5.8-3.8 5.8-7.9A3.45 3.45 0 0 0 12 7.8V18.2Z" fill="#4285F4" />
      <path d="M7.6 11.7h2.4l1.1-2 1.7 3.8 1.1-1.8h2.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HevyBrandIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#0F172A" />
      <path d="M7.2 7.5v9M16.8 7.5v9M7.2 12h9.6" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M5.5 9.5v5M18.5 9.5v5" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function ChatGptBrandIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="10" fill="#10A37F" />
      <path
        d="M12 6.8a2.7 2.7 0 0 1 2.4 1.45 2.7 2.7 0 0 1 2.7 3.95 2.7 2.7 0 0 1-1.5 3.85 2.7 2.7 0 0 1-3.6 1.15 2.7 2.7 0 0 1-3.6-1.15 2.7 2.7 0 0 1-1.5-3.85A2.7 2.7 0 0 1 9.6 8.25 2.7 2.7 0 0 1 12 6.8Z"
        stroke="#FFFFFF"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.1" stroke="#FFFFFF" strokeWidth="1.45" />
    </svg>
  );
}

export function ClaudeBrandIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="10" fill="#D97757" />
      <path
        d="M12 5.8v12.4M6.6 8.9l10.8 6.2M17.4 8.9 6.6 15.1M8.2 6.8l7.6 10.4M15.8 6.8l-7.6 10.4"
        stroke="#FFF7ED"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function GeminiBrandIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M12 2.5c1.1 5.1 4.4 8.4 9.5 9.5-5.1 1.1-8.4 4.4-9.5 9.5-1.1-5.1-4.4-8.4-9.5-9.5 5.1-1.1 8.4-4.4 9.5-9.5Z"
        fill="#4F46E5"
      />
      <path
        d="M12 5.2c.75 3.6 2.9 5.75 6.5 6.5-3.6.75-5.75 2.9-6.5 6.5-.75-3.6-2.9-5.75-6.5-6.5 3.6-.75 5.75-2.9 6.5-6.5Z"
        fill="#38BDF8"
        fillOpacity="0.45"
      />
    </svg>
  );
}

export function MetaMuseBrandIcon({ size = 18, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path
        d="M7.2 16.4c-2 0-3.4-1.7-3.4-4.1 0-2.6 1.6-4.7 3.7-4.7 1.7 0 3 1.4 4.5 3.9 1.5-2.5 2.8-3.9 4.5-3.9 2.1 0 3.7 2.1 3.7 4.7 0 2.4-1.4 4.1-3.4 4.1-1.7 0-2.9-1.1-4.8-3.9-1.9 2.8-3.1 3.9-4.8 3.9Z"
        stroke="#0081FB"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
