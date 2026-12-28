"use client";

import { X } from "lucide-react";
import { daysWord, openingDateText, type ReplayWindow } from "@/lib/replay";

/**
 * Shown on /yearchecklist from Feb 1 to Nov 30, when Replay is closed. Same
 * blue look as the "posted" screen: a big dashed yellow stamp with the
 * number of days until it opens again (the server counts them, Nigeria
 * time), and a way back to last year's Replay if they made one.
 */
export function ReplayClosed({
  win,
  onClose,
  onSeeLast,
}: {
  win: Extract<ReplayWindow, { phase: "closed" }>;
  onClose: () => void;
  /** Set when they made a Replay last year — opens it. */
  onSeeLast?: () => void;
}) {
  return (
    <div
      data-testid="replay-closed"
      data-days={win.daysUntilOpen}
      className="relative min-h-dvh overflow-hidden bg-[radial-gradient(80%_50%_at_100%_0%,rgba(11,176,255,0.5),rgba(11,176,255,0)_60%),linear-gradient(160deg,#0a49c2_0%,#1f68d0_100%)] font-nunito text-white"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07] invert"
        style={{ backgroundImage: "url('/brand/doodles.svg')", backgroundRepeat: "repeat", backgroundSize: "280px auto" }}
      />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[520px] flex-col px-6 pb-8">
        <div className="flex h-14 items-center">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            data-testid="replay-close"
            className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-white/15"
          >
            <X className="h-6 w-6" strokeWidth={2.6} />
          </button>
          <span className="flex-1 text-center text-xl font-black tracking-tight">Kampos</span>
          <span className="w-8" />
        </div>

        <div className="flex flex-1 flex-col items-center justify-center pb-10 text-center">
          <div className="text-[13px] font-black tracking-[0.2em] text-[#ffd45e]" data-testid="replay-eyebrow">
            REPLAY {win.lastYear} HAS CLOSED
          </div>
          <h1 className="mt-2 text-[36px] font-black leading-[1.06] tracking-[-0.8px]" data-testid="replay-title">
            See you in{" "}
            <b className="bg-[linear-gradient(transparent_58%,#ffd45e_58%)] px-[3px] font-black text-white">{win.year}</b>
          </h1>

          <div
            data-testid="replay-countdown"
            className="my-9 flex h-[190px] w-[190px] flex-col items-center justify-center rounded-full border-[3.5px] border-dashed border-[#ffd45e] bg-[#1560c9] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.6)] motion-safe:animate-[rp-stamp-in_0.6s_0.2s_cubic-bezier(.2,1.4,.4,1)_both]"
          >
            <i className="text-xs font-black not-italic tracking-[0.1em] text-[#ffd45e]">OPENS IN</i>
            <strong className="text-[78px] font-black leading-[0.95]" data-testid="replay-days">
              {win.daysUntilOpen}
            </strong>
            <em className="text-[19px] font-black not-italic text-[#ffd45e]">{win.daysUntilOpen === 1 ? "day" : "days"}</em>
          </div>

          <p className="max-w-[320px] text-[16px] font-bold leading-snug text-white/90" data-testid="replay-closed-note">
            Replay {win.lastYear} is closed now. It opens again on {openingDateText(win)}, which is in{" "}
            {daysWord(win.daysUntilOpen)}. Go and make more moments to tick. 😉
          </p>
          <p className="mt-3 max-w-[320px] text-[14px] font-bold leading-snug text-white/70">
            Every Replay already posted stays on the feed and on profiles.
          </p>

          {onSeeLast && (
            <button
              type="button"
              onClick={onSeeLast}
              data-testid="replay-see-last"
              className="mt-7 h-14 w-full max-w-[320px] rounded-[18px] bg-[#ffd45e] text-[17px] font-black text-[#0b2a6b] transition active:scale-[0.97]"
            >
              See my {win.lastYear} Replay
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`h-12 w-full max-w-[320px] rounded-[18px] text-[16px] font-black transition active:scale-[0.97] ${
              onSeeLast ? "mt-2.5 text-white/90" : "mt-7 bg-white/15 text-white"
            }`}
          >
            Back to feed
          </button>
        </div>
      </div>
    </div>
  );
}
