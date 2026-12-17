/**
 * Small circular progress ring. Draws in `currentColor`, so the caller picks
 * the color with a text-* class; the unfilled track is the same color at low
 * opacity. Same construction as the compose sheet's own UploadProgressRing,
 * just sized for inline use inside a badge.
 */
export function ProgressRing({
  percent,
  size = 14,
  stroke = 2.25,
  className = "",
}: {
  percent: number;
  size?: number;
  stroke?: number;
  className?: string;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(Math.max(percent, 0) / 100, 1);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={`-rotate-90 ${className}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} opacity={0.22} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - progress)}
        style={{ transition: "stroke-dashoffset 0.2s ease" }}
      />
    </svg>
  );
}
