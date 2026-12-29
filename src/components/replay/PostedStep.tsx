"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { mediaFit } from "@/lib/media";
import { REPLAY_TOTAL, parseReplay, replayTitle } from "@/lib/replay";
import { celebratePosted } from "./replayFx";
import { ReplayShareSheet } from "./ReplayShareSheet";
import type { Gist } from "@/types";

/**
 * Step 3 — the replay is live. Also what anyone who has ALREADY made their
 * replay sees whenever they open /yearchecklist again (`already`), instead
 * of the empty form. Big blue screen, their photo as a polaroid with the
 * score stamped on its corner, then Share / Copy link / Save image.
 */
export function PostedStep({
  gist,
  already,
  localPhotoUrl,
  photoFailed,
  retryingPhoto,
  onRetryPhoto,
  onClose,
}: {
  gist: Gist;
  already: boolean;
  /** The just-picked photo (so it shows instantly, before the server copy
   * is ready). */
  localPhotoUrl?: string | null;
  /** The replay is live but its photo didn't upload. */
  photoFailed: boolean;
  retryingPhoto: boolean;
  onRetryPhoto: () => void;
  onClose: () => void;
}) {
  const replay = parseReplay(gist.replay);
  const [sheet, setSheet] = useState<"save" | "share" | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // The big finish — once, and only for a replay that was JUST posted.
  useEffect(() => {
    if (!already) celebratePosted();
  }, [already]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (!replay) return null;

  const serverPhoto = gist.media?.find((m) => m.media_type !== "VIDEO")?.media_url;
  const photo = localPhotoUrl ?? (serverPhoto ? mediaFit(serverPhoto, 800) : null);
  const tier = replayTitle(replay.ticked);
  const link = typeof window !== "undefined" ? `${window.location.origin}/gist/${encodeURIComponent(gist.gist_id)}` : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setToast("Link copied");
    } catch {
      setToast("Could not copy. Long-press the link instead.");
    }
  }

  return (
    <div
      data-testid="replay-posted"
      data-already={already ? "1" : "0"}
      className="relative min-h-dvh overflow-hidden bg-[radial-gradient(80%_50%_at_100%_0%,rgba(11,176,255,0.5),rgba(11,176,255,0)_60%),linear-gradient(160deg,#0a49c2_0%,#1f68d0_100%)] font-nunito text-white"
    >
      <div className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col px-6 pb-8">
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

        <div className="flex flex-1 flex-col items-center pt-4 text-center">
          <div className="text-[13px] font-black tracking-[0.2em] text-[#ffd45e]" data-testid="replay-eyebrow">
            {already ? "ALREADY DONE" : "POSTED"}
          </div>
          <h1 className="mt-1.5 text-[34px] font-black leading-[1.08] tracking-[-0.6px]" data-testid="replay-title">
            {already ? `You already ticked your ${replay.year}.` : `Your ${replay.year} is live 🎉`}
          </h1>
          <p className="mt-2.5 max-w-[320px] text-[15.5px] font-bold leading-snug text-white/85">
            {already
              ? "Your score is in the feed and on your profile. Go and collect your reactions."
              : "It is in the feed and on your profile. Now send it to your people and see who beats you."}
          </p>

          {photo ? (
            <div className="relative my-7 w-[206px]">
              <figure className="rotate-[-3deg] rounded-[18px] bg-white p-2.5 pb-0 text-brand-ink shadow-[0_30px_50px_-24px_rgba(0,0,0,0.7)]">
                <div className="aspect-[1/1.1] overflow-hidden rounded-xl bg-brand/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo} alt="Your photo of the year" className="h-full w-full object-cover" data-testid="replay-posted-photo" />
                </div>
                <figcaption className="flex h-[42px] items-center justify-start pl-1 text-[13px] font-black">Kampos Replay {replay.year}</figcaption>
              </figure>
              <Stamp score={replay.score} className="absolute -bottom-[50px] -right-[62px] h-[104px] w-[104px]" small />
            </div>
          ) : (
            <Stamp score={replay.score} className="my-7 h-[156px] w-[156px]" />
          )}

          <div
            data-testid="replay-posted-tier"
            className="rounded-full bg-[#ffd45e] px-4 py-1.5 text-sm font-black text-[#0b2a6b]"
          >
            {tier}
          </div>

          {photoFailed && (
            <div
              role="alert"
              data-testid="replay-photo-failed"
              className="mt-5 flex w-full max-w-[340px] items-center gap-3 rounded-2xl bg-white/15 px-4 py-3 text-left text-sm font-bold"
            >
              <span className="flex-1">Your Replay is live, but the photo did not upload.</span>
              <button
                type="button"
                onClick={onRetryPhoto}
                disabled={retryingPhoto}
                data-testid="replay-retry-photo"
                className="shrink-0 rounded-xl bg-[#ffd45e] px-3.5 py-2 text-sm font-black text-[#0b2a6b] disabled:opacity-60"
              >
                {retryingPhoto ? "Trying…" : "Try again"}
              </button>
            </div>
          )}

          <div className="mt-auto flex w-full flex-col gap-2.5 pt-8 motion-safe:animate-[rp-rise_0.5s_0.5s_ease_both]">
            <button
              type="button"
              onClick={() => setSheet("share")}
              data-testid="replay-share"
              className="flex h-[58px] items-center justify-center gap-2.5 rounded-[18px] bg-[#ffd45e] text-lg font-black text-[#0b2a6b] shadow-[0_12px_24px_-12px_rgba(0,0,0,0.6)] transition active:scale-[0.97]"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0b2a6b" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 002 2h10a2 2 0 002-2v-5" />
              </svg>
              Share my score
            </button>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={copyLink}
                data-testid="replay-copy"
                className="h-[50px] flex-1 rounded-2xl bg-white/20 text-[15.5px] font-black transition active:scale-[0.97]"
              >
                Copy link
              </button>
              <button
                type="button"
                onClick={() => setSheet("save")}
                data-testid="replay-save"
                className="h-[50px] flex-1 rounded-2xl bg-white/20 text-[15.5px] font-black transition active:scale-[0.97]"
              >
                Save image
              </button>
            </div>
            <Link
              href={`/gist/${encodeURIComponent(gist.gist_id)}`}
              data-testid="replay-see-post"
              className="flex h-11 items-center justify-center text-[15px] font-extrabold underline"
            >
              See my post
            </Link>
          </div>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        data-testid="replay-toast"
        className={`pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-brand-ink px-4 py-2.5 text-sm font-extrabold text-white shadow-xl transition-all duration-300 ${
          toast ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
        }`}
      >
        {toast ?? ""}
      </div>

      <ReplayShareSheet
        open={sheet !== null}
        mode={sheet ?? "save"}
        gistId={gist.gist_id}
        year={replay.year}
        caption={`My ${replay.year} Kampos Replay: ${replay.score}/${REPLAY_TOTAL}. How many did you get?`}
        onClose={() => setSheet(null)}
        onDone={setToast}
      />
    </div>
  );
}

function Stamp({ score, className, small }: { score: number; className: string; small?: boolean }) {
  return (
    <div
      data-testid="replay-stamp"
      className={`flex flex-col items-center justify-center rounded-full border-[3.5px] border-dashed border-[#ffd45e] bg-[#1560c9] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.6)] motion-safe:animate-[rp-stamp-in_0.6s_0.3s_cubic-bezier(.2,1.4,.4,1)_both] ${className}`}
    >
      <i className={`font-black not-italic tracking-[0.1em] text-[#ffd45e] ${small ? "text-[11px]" : "text-xs"}`}>SCORE</i>
      <strong className={`font-black leading-[0.95] ${small ? "text-[46px]" : "text-[68px]"}`} data-testid="replay-posted-score">
        {score}
      </strong>
      <em className={`font-black not-italic text-[#ffd45e] ${small ? "text-[15px]" : "text-[19px]"}`}>/ {REPLAY_TOTAL}</em>
    </div>
  );
}
