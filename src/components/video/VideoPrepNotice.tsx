"use client";

import { Loader2 } from "lucide-react";

/**
 * Shown while a picked video is being shrunk on the phone/computer before it
 * uploads (see lib/videoShrink.ts). It can take several seconds for a long
 * clip, so it says what's going on and shows real progress instead of the
 * screen just seeming stuck.
 */
export default function VideoPrepNotice({
  percent,
  className = "",
}: {
  /** 0–100. */
  percent: number;
  className?: string;
}) {
  const pct = Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl bg-brand-tint px-3 py-2 font-nunito text-xs text-brand-dark ${className}`}
    >
      <div className="flex items-center gap-2">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span className="font-semibold">Preparing your video… {pct}%</span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-brand/15">
        <div className="h-full rounded-full bg-brand transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-faint">Making it smaller so it posts faster. Keep this screen open.</p>
    </div>
  );
}
