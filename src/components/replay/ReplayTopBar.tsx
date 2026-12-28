"use client";

import type { ReactNode } from "react";
import { ChevronLeft } from "@/components/ui/icons";
import { Wordmark } from "@/components/brand/Wordmark";

/** The slim top bar shared by the checklist and photo steps: back arrow,
 * the Kampos wordmark, and a small slot on the right. */
export function ReplayTopBar({
  onBack,
  backLabel,
  right,
}: {
  onBack: () => void;
  backLabel: string;
  right?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-[520px] items-center px-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          data-testid="replay-back"
          className="flex h-10 w-10 items-center justify-center rounded-full text-ink transition hover:bg-brand/10 dark:text-white"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <div className="flex flex-1 justify-center">
          <Wordmark accentClassName="text-brand" className="text-xl" />
        </div>
        <div className="flex h-10 min-w-10 items-center justify-end">{right}</div>
      </div>
    </header>
  );
}
