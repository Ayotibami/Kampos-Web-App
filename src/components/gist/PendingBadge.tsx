"use client";

import { ProgressRing } from "@/components/ui/ProgressRing";
import { usePostProgress } from "@/stores/postProgressStore";

/**
 * The tag on a gist that hasn't finished posting. While its photos/videos are
 * actually uploading it becomes a brand-blue pill with a live progress ring and
 * percentage; otherwise (text-only, queued offline, still creating) it stays
 * the plain amber "Pending".
 */
export function PendingBadge({ gistId, className = "" }: { gistId: string; className?: string }) {
  const percent = usePostProgress(gistId);

  if (percent === undefined) {
    return (
      <span
        className={`shrink-0 rounded-full bg-warning/15 px-1.5 py-0.5 font-nunito text-[10px] font-bold leading-none text-warning md:text-[11px] ${className}`}
      >
        Pending
      </span>
    );
  }

  return (
    <span
      role="status"
      aria-label={`Uploading ${percent}%`}
      className={`flex shrink-0 items-center gap-1 rounded-full bg-brand/10 py-0.5 pl-1 pr-1.5 font-nunito text-[10px] font-bold leading-none text-brand md:text-[11px] ${className}`}
    >
      <ProgressRing percent={percent} size={13} />
      <span className="tabular-nums">{percent}%</span>
    </span>
  );
}
