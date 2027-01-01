"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { Heart, MessageCircle, ShareIconFill, FlagIconFill, DeleteIconFill, VolumeIconFill, MuteIconFill, Plus, RefreshCw, ChevronLeft } from "@/components/ui/icons";
import { useAnyModalOpen } from "@/stores/modalStore";
import { CreateVideoSheet } from "@/components/video/CreateVideoSheet";
// Lively comments UI (demo data for now) — see components/comment/life
import { LifeSpotSheet } from "@/components/comment/life/LifeSpotSheet";
import { Avatar } from "@/components/ui/Avatar";
import { Linkify } from "@/components/ui/Linkify";
import { useAuthStore } from "@/stores/authStore";
import { useSpotStore, isSpotFeedFresh, type Spot } from "@/stores/spotStore";
import { gistColorFor } from "@/lib/brand";
import { ReportModal } from "@/components/gist/ReportModal";
import { ConfirmModal, ErrorModal } from "@/components/ui/FeedbackModal";
import { env } from "@/lib/env";
import { mediaVideo, retryVideo, videoHasNoPicture } from "@/lib/media";
import { timeAgo } from "@/lib/format";
import { playSound } from "@/lib/sounds";

function formatCount(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 >= 100 ? 1 : 0)}k`;
  return String(n);
}

// Roughly two lines' worth at this block's width/font-size — an
// approximation (no real layout measurement), same trade every "…more"
// truncation makes without measuring the actual rendered text.
const CAPTION_TRUNCATE_AT = 90;

function InfoTag({ children }: { children: string }) {
  return (
    <span className="rounded-full bg-white/15 px-2 py-0.5 font-nunito text-[9.5px] font-bold uppercase tracking-wide text-white/85">
      {children}
    </span>
  );
}

// How many cards on either side of the active one keep a real <video>
// mounted — active + 4 neighbors each way, 9 "hot" at once (bumped up from
// a radius of 1/3 total: too tight in practice — scrolling back to
// anything more than one card away always re-fetched from zero, and a
// normal scrolling pace kept aborting a neighbor's in-flight download
// before it finished, since the window slid past it before it had a
// chance to buffer). Everything farther out than this still renders just
// its poster image: no <video> tag at all, so no metadata request, no
// decoder, no memory held for it — this is what keeps a long scroll
// session from accumulating dozens of live video elements. See this
// screen's own windowing doc further down for the full reasoning.
const WINDOW_RADIUS = 4;

/** The pulsing dark-gradient-plus-center-play-glyph treatment — pulled out
 * of VideoCard so the exact same shimmer can also back VideoFeedSkeleton's
 * whole-page loading state below, instead of two independently-drifting
 * approximations of "this is loading". */
function VideoShimmerBackground() {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
      style={{
        background: "radial-gradient(120% 90% at 50% 38%, #16233d 0%, #0a1120 55%, #050810 100%)",
      }}
      aria-hidden
    >
      {/* The whole rectangle breathes together, not a highlight sweeping
          across it — a brand-tinted wash over the base gradient, fading in
          and out as one shape. */}
      <div className="absolute inset-0 animate-pulse bg-brand-accent/10" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex h-16 w-16 items-center justify-center">
          <div className="absolute inset-0 animate-pulse rounded-full bg-brand-accent/20 blur-md" />
          <div className="relative flex h-14 w-14 animate-pulse items-center justify-center rounded-full bg-brand-accent/15 ring-1 ring-brand-accent/25">
            <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5 fill-brand-accent/80">
              <path d="M6 4l14 8-14 8V4z" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The Spot feed's own first-load skeleton — shaped like a real VideoCard
 * (same shimmer background, same bottom-left poster-info block, same
 * bottom-right action rail positions) instead of a bare spinner sitting on
 * black, so the very first thing anyone sees already reads as "a video
 * feed is about to appear here" rather than a generic "something is
 * loading" moment. Every placeholder pulses via animate-pulse, same
 * treatment the shimmer itself already uses, so nothing here introduces a
 * new loading language of its own.
 */
export function VideoFeedSkeleton() {
  return (
    <div className="relative h-full w-full overflow-hidden bg-black" aria-hidden>
      <VideoShimmerBackground />

      {/* Poster-info block stand-in — avatar circle, handle, tag pills,
          caption lines — same bottom-[104px] position a real card's own
          block sits at, so nothing jumps once real content lands. */}
      <div className="absolute bottom-[104px] left-4 right-[70px] z-10 flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <div className="h-6 w-6 shrink-0 animate-pulse rounded-full bg-white/20" />
          <div className="h-3 w-24 animate-pulse rounded-full bg-white/20" />
        </div>
        <div className="flex gap-1.5">
          <div className="h-4 w-14 animate-pulse rounded-full bg-white/10" />
          <div className="h-4 w-20 animate-pulse rounded-full bg-white/10" />
        </div>
        <div className="mt-1 h-3 w-full animate-pulse rounded-full bg-white/10" />
        <div className="h-3 w-2/3 animate-pulse rounded-full bg-white/10" />
      </div>

      {/* Action rail stand-in — same 5-slot, bottom-[104px] positioning as
          the real compose/like/comment/share/flag column. */}
      <div className="absolute bottom-[104px] right-2.5 z-10 flex flex-col items-center gap-4">
        <div className="h-10 w-10 animate-pulse rounded-full bg-white/15" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-6 w-6 animate-pulse rounded-full bg-white/15" />
        ))}
      </div>
    </div>
  );
}

function VideoCard({
  video,
  active,
  distance,
  muted,
  myImageUrl,
  onToggleMute,
  onLike,
  onCompose,
  onOpenComments,
  onShare,
  onFlag,
  onDelete,
}: {
  video: Spot;
  active: boolean;
  /** |this card's index - the active card's index| — how far it is from
   * the one actually playing. Only ever used to decide whether this card
   * keeps a real <video> mounted (see WINDOW_RADIUS); nothing here reads
   * it for anything else. */
  distance: number;
  muted: boolean;
  /** The VIEWER's own avatar (not this card's poster) — the compose button
   * is "your own picture with a + badge", same "add a story" language
   * Instagram/Snapchat use, not a generic camera icon. Null falls back to
   * Avatar's own plain-grey-circle degrade path. */
  myImageUrl: string | null;
  onToggleMute: () => void;
  onLike: () => void;
  onCompose: () => void;
  onOpenComments: () => void;
  onShare: () => void;
  /** Rejects on failure (spotStore.report's own contract) — this card's own
   * report modal awaits it directly to show a real error instead of
   * silently swallowing it, now that there's an actual surface to show one
   * on (there wasn't, before this modal existed). */
  onFlag: (reason: string) => Promise<void>;
  /** Rejects on failure (spotStore.removeSpot's own contract) — this card's
   * own delete confirm modal awaits it directly to show a real error and
   * stay open, same reasoning onFlag above already gives. */
  onDelete: () => Promise<void>;
}) {
  const renderVideo = distance <= WINDOW_RADIUS;
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrubRef = useRef<HTMLDivElement>(null);
  const anyModalOpen = useAnyModalOpen();
  const [paused, setPaused] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState<string>();
  const viewerAvitag = useAuthStore((s) => s.avitag);
  // Own content swaps the Report slot for Delete — reporting yourself makes
  // no sense (the backend already rejects it), and this rail only has room
  // for one of the two per card.
  const isOwn = video.avitag === viewerAvitag;
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();
  const [pop, setPop] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [progress, setProgress] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  // A real clip starts genuinely not-ready until its own onLoadedData
  // fires — the shimmer skeleton below covers that gap.
  const [videoReady, setVideoReady] = useState(false);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const liked = video.my_reaction === "LIKE";
  const caption = video.caption ?? "";

  // While a real clip hasn't loaded its first frame yet, it's implicitly
  // paused — there's nothing to actually be playing or resuming, so this
  // state can't silently drift out of sync with what's genuinely on
  // screen (the shimmer skeleton, not video content).
  const shouldPlay = active && !paused && !anyModalOpen && videoReady;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (shouldPlay) el.play().catch(() => {});
    else el.pause();
  }, [shouldPlay]);

  useEffect(() => {
    const el = videoRef.current;
    if (el) el.muted = muted;
  }, [muted]);

  // Real playback position — skipped while actively scrubbing so a drag
  // doesn't fight with the video's own timeupdate events snapping the thumb
  // back mid-gesture. Also re-bound on renderVideo, not just scrubbing —
  // without that, re-entering the window (a fresh <video> element, see
  // WINDOW_RADIUS) wouldn't get this listener re-attached to the NEW
  // element until scrubbing happened to change for some unrelated reason.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onTimeUpdate = () => {
      if (!scrubbing && el.duration) setProgress(el.currentTime / el.duration);
    };
    el.addEventListener("timeupdate", onTimeUpdate);
    return () => el.removeEventListener("timeupdate", onTimeUpdate);
  }, [scrubbing, renderVideo]);

  // Leaving the window resets this card's own playback session — same
  // "scroll away, scroll back, it replays from the start" behavior TikTok
  // itself has, and it's what keeps the shimmer skeleton honest: without
  // resetting videoReady, re-entering the window would briefly show the
  // OLD "ready" state for a video element that hasn't decoded a single
  // frame yet.
  useEffect(() => {
    if (!renderVideo) {
      setVideoReady(false);
      setPaused(false);
      setProgress(0);
    }
  }, [renderVideo]);

  // iOS Safari in particular can keep buffering/holding the decoder for a
  // beat after a plain DOM removal — explicitly clearing src and calling
  // load() right before this card's <video> is torn down forces it to
  // actually abort and release the resource, not just visually disappear.
  // `el` is captured here (while the element still exists) rather than
  // re-read inside the cleanup itself, which by the time it runs would see
  // videoRef.current already nulled out by React's own unmount handling.
  //
  // isFirstRun guards against a real bug this had: React 18 Strict Mode
  // (on by default in Next dev) mounts every component twice — mount,
  // simulate-unmount, mount again — specifically to catch effects that
  // don't clean up correctly. Without this guard, that SIMULATED unmount
  // right after a real mount would call this cleanup for real, stripping
  // src off a <video> that had never even started loading — confirmed
  // live: every card inside the window at first paint got its src wiped
  // before React ever got a chance to use it (readyState stuck at 0
  // forever), while cards that entered the window later via a genuine
  // scroll-triggered transition loaded fine. The teardown below is
  // destructive and non-idempotent (unlike e.g. removeEventListener), so
  // it can only ever safely run on a REAL transition, never on Strict
  // Mode's synthetic one.
  const isFirstCleanupRun = useRef(true);
  useEffect(() => {
    const el = videoRef.current;
    const wasFirstRun = isFirstCleanupRun.current;
    isFirstCleanupRun.current = false;
    if (!el) return;
    return () => {
      if (wasFirstRun) return;
      try {
        el.pause();
        el.removeAttribute("src");
        el.load();
      } catch {
        /* best-effort — nothing else to do once the element's on its way out */
      }
    };
  }, [renderVideo]);

  const seekFromClientX = useCallback((clientX: number) => {
    const bar = scrubRef.current;
    const el = videoRef.current;
    if (!bar || !el || !el.duration || Number.isNaN(el.duration)) return;
    const rect = bar.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setProgress(frac);
    el.currentTime = frac * el.duration;
  }, []);

  const handleScrubDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setScrubbing(true);
      seekFromClientX(e.clientX);
    },
    [seekFromClientX],
  );
  const handleScrubMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!scrubbing) return;
      e.stopPropagation();
      seekFromClientX(e.clientX);
    },
    [scrubbing, seekFromClientX],
  );
  const handleScrubUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    e.stopPropagation();
    setScrubbing(false);
  }, [scrubbing]);

  const handleReportSubmit = async (reason: string) => {
    setReporting(true);
    setReportError(undefined);
    try {
      await onFlag(reason);
      setShowReportModal(false);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : "Failed to report this Spot");
    } finally {
      setReporting(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setDeleteError(undefined);
    // spotStore.removeSpot() now removes the card optimistically (and
    // rolls back on failure) — the confirm modal closes and the sound
    // fires right here, alongside that instant removal, instead of both
    // waiting on the network. A failure still surfaces through the
    // separate ErrorModal below even though this modal has already closed.
    setShowDeleteConfirm(false);
    playSound("delete");
    try {
      await onDelete();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete this Spot");
    } finally {
      setDeleting(false);
    }
  };

  const popHeart = useCallback(() => {
    setPop(false);
    // restart the animation even if it's already mid-pop from a rapid re-tap
    requestAnimationFrame(() => setPop(true));
  }, []);

  const handleTap = useCallback(() => {
    if (tapTimer.current) {
      // second tap within the window — treat as a double-tap-to-like, never
      // a double-tap-to-UNlike (see spotStore.toggleLike — this only ever
      // fires the like path visually via popHeart, but toggleLike itself
      // does flip an already-liked video back off if tapped through the
      // rail's own heart button; double-tap on the video itself is
      // deliberately like-only, matching TikTok convention).
      clearTimeout(tapTimer.current);
      tapTimer.current = null;
      if (!liked) onLike();
      popHeart();
      return;
    }
    tapTimer.current = setTimeout(() => {
      tapTimer.current = null;
      setPaused((p) => !p);
    }, 260);
  }, [liked, onLike, popHeart]);

  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current);
  }, []);

  const initials = video.avitag.slice(0, 2).toUpperCase();
  const avatarColor = gistColorFor(video.avitag);

  return (
    // overflow-hidden is load-bearing here, not decorative — see git
    // history: an unset overflow-x next to overflow-y:auto on the scroll
    // container computes AS auto too (CSS spec interop rule), which made
    // the whole feed horizontally scrollable and let real (never-perfectly-
    // vertical) touch gestures defeat the mandatory vertical snap.
    <div className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-black" onClick={handleTap}>
      {renderVideo ? (
        <video
          ref={videoRef}
          // mediaVideo (f_auto,q_auto) — same codec/quality negotiation
          // Gist's own video tiles already apply (see GistMediaGrid.tsx).
          // Without it this served back whatever codec/container the
          // uploading device recorded in, verbatim: an iPhone records HEVC
          // by default, and Chrome (desktop and Android alike, most of
          // this app's viewers) can't decode HEVC in a plain <video> tag —
          // a raw media_url from a gallery-picked iPhone clip would sit on
          // the shimmer indefinitely instead of ever firing onLoadedData,
          // while the exact same clip through Gist's media pipeline plays
          // fine, since that path already negotiates a compatible codec.
          src={video.media_url ? mediaVideo(video.media_url) : undefined}
          poster={video.thumbnail_url ?? undefined}
          // object-contain + a solid black bed, not object-cover — a clip
          // that isn't 9:16 (landscape, square, whatever a student's phone
          // actually recorded) letterboxes with dark bars instead of being
          // cropped, same fallback TikTok itself uses for non-portrait
          // uploads.
          className="absolute inset-0 h-full w-full bg-black object-contain"
          loop
          playsInline
          muted={muted}
          // Only the active card actually needs the full file ready to go;
          // its one neighbor on each side (still within WINDOW_RADIUS)
          // just grabs enough to know duration/dimensions so a swipe to it
          // has a head start, not the whole download.
          preload={active ? "auto" : "metadata"}
          onLoadedData={() => setVideoReady(true)}
          // Try the other rendition instead of sitting on the shimmer — on a
          // failure, or a codec that loads with sound but no picture.
          onError={(e) => { if (video.media_url) retryVideo(e.currentTarget, video.media_url, active); }}
          onLoadedMetadata={(e) => {
            if (video.media_url && videoHasNoPicture(e.currentTarget)) retryVideo(e.currentTarget, video.media_url, active);
          }}
        />
      ) : (
        // Outside the window — no <video> element at all (see
        // WINDOW_RADIUS), just its poster sitting in the same box so
        // swiping toward it shows something immediately instead of a
        // blank frame while its real <video> mounts.
        <img
          src={video.thumbnail_url ?? undefined}
          alt=""
          className="absolute inset-0 h-full w-full bg-black object-contain"
        />
      )}

      {/* Shimmer skeleton — covers the gap between a real <video> mounting
          and its first decoded frame; fades out the instant onLoadedData
          fires above. Gated on renderVideo too, not just videoReady — a
          poster-only card has nothing loading, so it never shows this
          (videoReady never flips true for it either, but without this
          guard it'd shimmer forever, misrepresenting "not loaded yet" as
          "actively loading"). */}
      {renderVideo && !videoReady && <VideoShimmerBackground />}

      {/* Center heart-burst on double-tap-to-like — purely decorative, the
          real like state lives in the rail button below. */}
      {pop && (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
          onAnimationEnd={() => setPop(false)}
        >
          <Heart className="h-24 w-24 animate-[heart-pop_0.55s_ease_forwards]" fill="#ff4d6d" stroke="#ff4d6d" />
        </div>
      )}

      {/* Paused affordance — a single tap toggles play/pause; this just
          confirms it happened. Gated on videoReady too — while the shimmer
          skeleton is showing (its own center glyph, above), this would
          otherwise stack a second play icon right on top of it. */}
      {paused && videoReady && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/35">
            <svg viewBox="0 0 24 24" className="ml-1 h-7 w-7 fill-white">
              <path d="M6 4l14 8-14 8V4z" />
            </svg>
          </div>
        </div>
      )}

      {/* h-4 hit-area, not just the thin visible bar — a 2.5px line is
          nearly impossible to land a finger on; kept short enough (16px)
          to clear the mute button just below it (top-5 = 20px). */}
      {/* Not interactive at all on a poster-only card (renderVideo=false)
          — there's no real <video> for seekFromClientX to act on (it
          already no-ops safely via its own `!el` guard), but skipping the
          handlers/touchAction entirely here is what stops it from eating
          a vertical swipe gesture over a card that isn't actually
          scrubbable. `progress` is already pinned at 0 for these (reset
          alongside videoReady, see its own effect), so the bar correctly
          shows empty rather than some stale position from before it left
          the window. */}
      <div
        ref={scrubRef}
        className="absolute inset-x-0 top-[env(safe-area-inset-top,0px)] z-10 flex h-4 items-center px-3.5"
        style={renderVideo ? { touchAction: "none" } : undefined}
        onPointerDown={renderVideo ? handleScrubDown : undefined}
        onPointerMove={renderVideo ? handleScrubMove : undefined}
        onPointerUp={renderVideo ? handleScrubUp : undefined}
        onPointerCancel={renderVideo ? handleScrubUp : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative h-[2.5px] w-full rounded-full bg-white/25">
          <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(progress, 1) * 100}%` }} />
          {renderVideo && (
            <div
              className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_3px_rgba(0,0,0,0.25)]"
              style={{ left: `${Math.min(progress, 1) * 100}%` }}
            />
          )}
        </div>
      </div>
      <button
        type="button"
        aria-label={muted ? "Unmute" : "Mute"}
        onClick={(e) => {
          e.stopPropagation();
          onToggleMute();
        }}
        className="absolute right-3 top-[calc(1.25rem+env(safe-area-inset-top,0px))] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white"
      >
        {muted ? <MuteIconFill className="h-[18px] w-[18px]" weight="fill" /> : <VolumeIconFill className="h-[18px] w-[18px]" weight="fill" />}
      </button>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[46%] bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

      {/* bottom-[104px], not 84 — clears MobileTabBar now that it floats as
          a pill lifted off the edge instead of a flush full-width bar. */}
      <div className="absolute bottom-[104px] left-4 right-[70px] z-10">
        <div className="flex items-center gap-1.5 font-nunito text-[13px] font-extrabold text-white">
          {/* stopPropagation — without it this bubbles up to the card's own
              onClick={handleTap} (tap-to-pause), same reasoning every other
              in-card control here (mute, report, the caption's own "…more")
              already needs it for. */}
          <Link
            href={`/${video.avitag}`}
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-1.5"
          >
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full text-[9.5px] font-extrabold text-white ring-2 ring-white/80"
              style={{ backgroundColor: avatarColor }}
            >
              {video.image_url ? <Avatar src={video.image_url} /> : initials}
            </span>
            {video.avitag}
          </Link>
          {/* Same "@handle · time" convention every other card in this app
              already uses (AdminGistCard, ProfileGistCard, ...) — just
              inline here rather than a separate line, since this card's
              handle is already the only identity line (no separate display
              name above it). Lighter weight than the handle itself so it
              reads as secondary metadata, not competing for attention. */}
          <span className="font-semibold text-white/70">· {timeAgo(video.created_at)}</span>
        </div>

        {(video.campus_tag || video.major_tag || video.level) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {video.campus_tag && <InfoTag>{video.campus_tag}</InfoTag>}
            {video.major_tag && <InfoTag>{video.major_tag}</InfoTag>}
            {video.level && <InfoTag>{`${video.level}L`}</InfoTag>}
          </div>
        )}

        {caption && (
          <p
            // The WHOLE caption is the tap target when truncated, not just
            // the "…" — a much easier, more forgiving target than a single
            // character.
            onClick={(e) => {
              if (caption.length <= CAPTION_TRUNCATE_AT || captionExpanded) return;
              e.stopPropagation();
              setCaptionExpanded(true);
            }}
            role={!captionExpanded && caption.length > CAPTION_TRUNCATE_AT ? "button" : undefined}
            aria-label={!captionExpanded && caption.length > CAPTION_TRUNCATE_AT ? "Show full caption" : undefined}
            className={`mt-1.5 whitespace-pre-wrap font-nunito text-[13px] font-semibold text-white/95 ${
              captionExpanded ? "" : "line-clamp-2"
            } ${!captionExpanded && caption.length > CAPTION_TRUNCATE_AT ? "cursor-pointer" : ""}`}
          >
            <Linkify
              text={
                captionExpanded || caption.length <= CAPTION_TRUNCATE_AT
                  ? caption
                  : caption.slice(0, CAPTION_TRUNCATE_AT).trimEnd()
              }
            />
            {!captionExpanded && caption.length > CAPTION_TRUNCATE_AT && (
              <span className="pl-0.5 font-extrabold text-white">&hellip;</span>
            )}
          </p>
        )}
      </div>

      <div className="absolute bottom-[104px] right-2.5 z-10 flex flex-col items-center gap-4">
        {/* Own compose entry, top of the rail — the viewer's OWN avatar with
            a + badge, the same "add a story" language Instagram/Snapchat
            use, not a generic camera icon. The brand ring is what keeps this
            reading as a deliberate, on-brand button no matter what a given
            person's actual photo looks like; Avatar's own fallback (a plain
            grey circle) covers anyone with no picture set. Sized a step up
            from the plain h-6 icon buttons below it — this is the one
            creation action on a rail that's otherwise all engagement. */}
        <button
          type="button"
          aria-label="Record or upload a Spot"
          onClick={(e) => {
            e.stopPropagation();
            onCompose();
          }}
          className="relative flex h-10 w-10 items-center justify-center"
        >
          {/* Clipping lives on this inner wrapper, not the button itself —
              the plus badge below is a sibling positioned to hang slightly
              past the button's own edge (-bottom-0.5 -right-0.5), which an
              overflow-hidden on the button would clip right along with the
              avatar photo it's actually meant for. */}
          <span className="h-full w-full overflow-hidden rounded-full bg-black/40 ring-2 ring-brand">
            <Avatar src={myImageUrl} />
          </span>
          <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white text-brand ring-2 ring-brand">
            <Plus className="h-2 w-2" strokeWidth={3} />
          </span>
        </button>
        <button
          type="button"
          aria-label={liked ? "Unlike" : "Like"}
          onClick={(e) => {
            e.stopPropagation();
            onLike();
            if (!liked) {
              popHeart();
              playSound("pop");
            }
          }}
          className="flex flex-col items-center gap-1"
        >
          <Heart className="h-6 w-6" stroke="#fff" strokeWidth={1.8} fill={liked ? "#ff4d6d" : "none"} style={{ color: liked ? "#ff4d6d" : undefined }} />
          <span className="font-nunito text-[10.5px] font-extrabold tabular-nums text-white">
            {formatCount(video.reactions_count)}
          </span>
        </button>
        <button
          type="button"
          aria-label="View comments"
          onClick={(e) => {
            e.stopPropagation();
            onOpenComments();
          }}
          className="flex flex-col items-center gap-1"
        >
          <MessageCircle className="h-6 w-6" stroke="#fff" strokeWidth={1.8} />
          <span className="font-nunito text-[10.5px] font-extrabold tabular-nums text-white">
            {formatCount(video.comments_count)}
          </span>
        </button>
        <button
          type="button"
          aria-label="Share"
          onClick={(e) => {
            e.stopPropagation();
            onShare();
          }}
          className="flex flex-col items-center gap-1"
        >
          <ShareIconFill className="h-6 w-6" weight="fill" style={{ color: "#fff" }} />
          <span className="font-nunito text-[10.5px] font-extrabold tabular-nums text-white">
            {formatCount(video.shares_count)}
          </span>
        </button>
        {/* Own content swaps this same slot for Delete instead of Report —
            reporting yourself isn't a real action, and deleting your own
            Spot is exactly as deliberate/infrequent as reporting someone
            else's, so it earns the same real-estate. */}
        {isOwn ? (
          <button
            type="button"
            aria-label="Delete Spot"
            onClick={(e) => {
              e.stopPropagation();
              setShowDeleteConfirm(true);
            }}
            className="flex flex-col items-center gap-1"
          >
            <DeleteIconFill className="h-6 w-6" weight="regular" style={{ color: "#fff" }} />
          </button>
        ) : (
          // No count shown here, deliberately — reports aren't a public
          // metric. Opens the same reason-picker dialog Gist uses (just
          // re-worded for video), not an instant one-tap report — a report
          // is a deliberate, considered action. Icon fills brand-colored
          // once already flagged (my_report, persisted server-side),
          // disabled from then on so a second tap is a no-op instead of a
          // second, wasted request.
          <button
            type="button"
            aria-label={video.my_report ? "Reported" : "Report"}
            disabled={video.my_report}
            onClick={(e) => {
              e.stopPropagation();
              setShowReportModal(true);
            }}
            className="flex flex-col items-center gap-1 disabled:opacity-70"
          >
            <FlagIconFill
              className="h-6 w-6"
              weight={video.my_report ? "fill" : "regular"}
              // #165abf mirrors globals.css's --color-brand — this file
              // already reaches for raw hex on every other rail icon (the
              // liked heart, the share glyph) rather than a Tailwind class,
              // since these are SVG color props, not classNames.
              style={{ color: video.my_report ? "#165abf" : "#fff" }}
            />
          </button>
        )}
      </div>

      {isOwn && (
        <ConfirmModal
          open={showDeleteConfirm}
          onClose={() => (deleting ? undefined : setShowDeleteConfirm(false))}
          onConfirm={handleConfirmDelete}
          loading={deleting}
          title="Delete this Spot?"
          message="This can't be undone."
          confirmLabel="Delete"
          icon={<DeleteIconFill size={26} weight="fill" />}
        />
      )}
      <ErrorModal open={!!deleteError} onClose={() => setDeleteError(undefined)} message={deleteError} />

      <ReportModal
        open={showReportModal}
        onClose={() => (reporting ? undefined : setShowReportModal(false))}
        onSubmit={handleReportSubmit}
        loading={reporting}
        title="Report this Spot"
        bodyText={
          <>
            Kampos is a safe space — we work hard to keep Spot free of harmful content.
            If this Spot breaks our{" "}
            <a
              href={env.COMMUNITY_GUIDELINES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand underline underline-offset-2"
            >
              community guidelines
            </a>
            , report it and we&apos;ll review and act on it. Rest assured, your report is 100%
            anonymous.
          </>
        }
      />
      <ErrorModal open={!!reportError} onClose={() => setReportError(undefined)} message={reportError} />
    </div>
  );
}

/**
 * The real, current visible height of the screen — NOT `100dvh`. iOS
 * Safari's address bar collapses/expands as you scroll, and `dvh` doesn't
 * always recompute reliably mid-gesture on real devices.
 * `window.visualViewport` fires reliably as the real toolbar animates, so
 * every card's height is driven from this measured pixel value instead.
 */
function useRealViewportHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const measure = () => {
      const h = window.visualViewport?.height ?? window.innerHeight;
      setHeight(Math.round(h));
    };
    measure();
    window.visualViewport?.addEventListener("resize", measure);
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    return () => {
      window.visualViewport?.removeEventListener("resize", measure);
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, []);

  return height;
}

/** Fired once via `navigator.share` where available (mobile Safari/Chrome's
 * native share sheet), falling back to a clipboard copy elsewhere (desktop
 * Chrome/Firefox have no Web Share API). Either way, `onShared` only fires
 * once the share genuinely went out/was copied — not just because the
 * button was tapped — matching the backend's own "log a share when it
 * actually completes" contract (see spot.controller.ts's `share` doc). */
async function shareSpot(spotId: string, caption: string | null, onShared: (platform: string) => void) {
  const url = `${window.location.origin}/spot?spot=${spotId}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: caption || "Check this out on Kampos Spot", url });
      onShared("native");
    } catch {
      // AbortError (user dismissed the sheet) or any other failure — no
      // share happened, so no /share call either.
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    onShared("clipboard");
  } catch {
    /* clipboard permission denied — nothing else to fall back to here */
  }
}

function VideoFeedContentInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Profile mode — reached by tapping a cell in ProfileView's Spot grid
  // (`/spot?spot=<id>&user=<avitag>&back=<path>`). While `user` is present,
  // this screen scrolls through THAT profile's own Spots instead of the
  // global feed — the grid tap opens a real vertical feed scoped to one
  // person, not just a single clip with nowhere to swipe. `back`, when
  // present, is where the top-right arrow returns to (see below); its
  // absence is also how a plain global-feed deep link (an external share
  // link — see shareSpot's own `/spot?spot=...` URL) is told apart from a
  // grid tap, since a share link never carries `back`.
  const profileAvitag = searchParams.get("user");
  const isProfileMode = !!profileAvitag;
  const deepLinkSpotId = searchParams.get("spot");
  const backHref = searchParams.get("back");

  const viewportHeight = useRealViewportHeight();
  const globalSpots = useSpotStore((s) => s.spots);
  const globalLoading = useSpotStore((s) => s.loading);
  const globalError = useSpotStore((s) => s.error);
  const globalExhausted = useSpotStore((s) => s.exhausted);
  const userSpots = useSpotStore((s) => s.userSpots);
  const userSpotsLoading = useSpotStore((s) => s.userSpotsLoading);
  const userSpotsError = useSpotStore((s) => s.userSpotsError);
  const userSpotsExhausted = useSpotStore((s) => s.userSpotsExhausted);
  // Whichever list this screen is actually showing — every render below
  // (windowing, active-card tracking, infinite scroll) reads only these
  // four, with zero further isProfileMode branching needed downstream.
  const spots = isProfileMode ? userSpots : globalSpots;
  const loading = isProfileMode ? userSpotsLoading : globalLoading;
  const error = isProfileMode ? userSpotsError : globalError;
  const exhausted = isProfileMode ? userSpotsExhausted : globalExhausted;

  const fetchFeed = useSpotStore((s) => s.fetchFeed);
  const loadMore = useSpotStore((s) => s.loadMore);
  const fetchUserSpots = useSpotStore((s) => s.fetchUserSpots);
  const loadMoreUserSpots = useSpotStore((s) => s.loadMoreUserSpots);
  const fetchSpotById = useSpotStore((s) => s.fetchSpotById);
  const insertSpotIfMissing = useSpotStore((s) => s.insertSpotIfMissing);
  const insertUserSpotIfMissing = useSpotStore((s) => s.insertUserSpotIfMissing);
  const toggleLike = useSpotStore((s) => s.toggleLike);
  const shareAction = useSpotStore((s) => s.share);
  const reportAction = useSpotStore((s) => s.report);
  const removeSpot = useSpotStore((s) => s.removeSpot);
  const recordView = useSpotStore((s) => s.recordView);
  const prependSpot = useSpotStore((s) => s.prependSpot);
  // Same lookup MobileTabBar's own "You" tab avatar uses — the compose
  // button's picture is the viewer's own, not tied to any particular card.
  const myImageUrl = useAuthStore(
    (s) => (s.profiles.find((p) => p.avitag === s.avitag)?.image_url as string | undefined) ?? null,
  );

  const [activeId, setActiveId] = useState<string>("");
  const [muted, setMuted] = useState(true);
  const [composeOpen, setComposeOpen] = useState(false);
  const [commentsSpotId, setCommentsSpotId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const lastViewedRef = useRef<string>("");
  // Guards both the "jump to a deep-linked clip" effect and its
  // fetchSpotById fallback below against re-running for the same id once
  // either has already handled it — without it, a spot that never resolves
  // (bad id, deleted) would otherwise retry the fetch on every unrelated
  // spots-array update.
  const deepLinkHandledRef = useRef<string | null>(null);

  useEffect(() => {
    if (isProfileMode && profileAvitag) void fetchUserSpots(profileAvitag);
    // Skip re-fetching the global feed if what's already sitting in the
    // store is still within SPOT_FEED_TTL_MS — same "trust it, don't
    // refetch" window /feed and profile already give their own snapshots.
    // Unlike those two, `spots` lives in this global store rather than
    // component state, so it never actually disappeared on the previous
    // unmount — this check is purely about not throwing it away and
    // re-showing a loading spinner for data that's still good.
    else if (!isProfileMode && !isSpotFeedFresh()) void fetchFeed();
    // loadMore/loadMoreUserSpots (triggered by the sentinel below) handle
    // every page after this first one — this effect only ever fires the
    // FIRST fetch for whichever mode/avitag is currently active, and reruns
    // if that mode or avitag itself changes (e.g. one profile's grid to
    // another's, without a full page remount).
  }, [isProfileMode, profileAvitag, fetchUserSpots, fetchFeed]);

  // Resolves activeId to a deep-linked spot (a grid tap or a share link)
  // whenever the URL's OWN target changes, falling back to the first item
  // only when there's no deep link at all. Driven by comparing
  // deepLinkSpotId itself against deepLinkHandledRef — NOT by "has activeId
  // ever been set" (an earlier version's bug): Next's App Router does not
  // necessarily remount this component just because `/spot`'s search
  // params changed, so tapping one grid cell, hitting back, then tapping a
  // DIFFERENT cell can reuse the exact same mounted instance. A guard keyed
  // on activeId alone would see it already truthy (from the first tap) and
  // never re-resolve to the second tap's spot at all — confirmed live: a
  // second tap kept showing whatever the first tap had already landed on.
  // Keying on deepLinkSpotId itself means a genuinely new target always
  // gets picked up, while an unrelated re-render (a like toggling, spots
  // reference changing) correctly does nothing once already resolved.
  useEffect(() => {
    if (spots.length === 0) return;
    if (deepLinkSpotId) {
      if (deepLinkHandledRef.current === deepLinkSpotId) return; // already resolved (or being fetched, see the fallback effect below) for this exact target
      if (spots.some((s) => s.spot_id === deepLinkSpotId)) {
        deepLinkHandledRef.current = deepLinkSpotId;
        setActiveId(deepLinkSpotId);
      }
      return; // not found yet — the fallback fetch effect below owns this case, sharing the same ref
    }
    if (!activeId) setActiveId(spots[0].spot_id);
  }, [spots, deepLinkSpotId, activeId]);

  // Scrolls to a deep-linked spot's exact position once activeId has
  // resolved to it AND viewportHeight is known — its own effect, separate
  // from the one above, specifically because those two conditions don't
  // reliably become true at the same time: viewportHeight starts out null
  // (see useRealViewportHeight's own doc) and is very often still null on
  // the very first render where spots finish loading. Keyed on
  // deepLinkSpotId itself (scrolledForDeepLinkRef), same reasoning as the
  // resolve effect above — a plain "have we EVER scrolled" boolean would
  // block a second tap's scroll just as surely as the old activeId-keyed
  // guard blocked its activeId resolution.
  const scrolledForDeepLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deepLinkSpotId || !viewportHeight) return;
    if (scrolledForDeepLinkRef.current === deepLinkSpotId) return;
    if (activeId !== deepLinkSpotId) return; // not resolved to this spot yet
    const idx = spots.findIndex((s) => s.spot_id === deepLinkSpotId);
    if (idx === -1) return;
    scrolledForDeepLinkRef.current = deepLinkSpotId;
    requestAnimationFrame(() => {
      containerRef.current?.scrollTo({ top: idx * viewportHeight, behavior: "instant" as ScrollBehavior });
    });
  }, [activeId, deepLinkSpotId, spots, viewportHeight]);

  // Fallback for a deep-linked spot that ISN'T on the loaded list's first
  // page (an old clip past the 50-item cap, or a share link to something
  // outside whatever the global feed's ranking surfaced) — fetches it
  // individually and splices it in at the front, same "no scroll-up, but
  // scroll-down still works" shape a brand-new share link already had
  // before profile mode existed. Waits for the primary load to finish
  // (`loading` false) so it never races the list's own fetch replacing the
  // array wholesale.
  useEffect(() => {
    if (!deepLinkSpotId || loading || deepLinkHandledRef.current === deepLinkSpotId) return;
    if (spots.some((s) => s.spot_id === deepLinkSpotId)) return; // handled by the effect above instead
    deepLinkHandledRef.current = deepLinkSpotId;
    void fetchSpotById(deepLinkSpotId).then((spot) => {
      if (!spot) return;
      if (isProfileMode) insertUserSpotIfMissing(spot);
      else insertSpotIfMissing(spot);
      setActiveId(spot.spot_id);
      requestAnimationFrame(() => {
        containerRef.current?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      });
    });
  }, [deepLinkSpotId, loading, spots, isProfileMode, fetchSpotById, insertSpotIfMissing, insertUserSpotIfMissing]);

  // Which card is "active" (the one actually playing) — the same
  // threshold-based IntersectionObserver-on-each-card pattern this screen
  // has always used.
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const id = (entry.target as HTMLElement).dataset.videoId;
            if (id) setActiveId(id);
          }
        }
      },
      { root, threshold: [0.6] },
    );
    root.querySelectorAll("[data-video-id]").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [spots]);

  // Infinite scroll — same sentinel-in-the-scroll-container pattern
  // FeedContent.tsx's Gist feed already uses: a nearly-invisible div near
  // the end of the loaded list, watched by its own IntersectionObserver,
  // firing loadMore()/loadMoreUserSpots() the moment it scrolls into view.
  // Not rendered at all once the feed is exhausted, so a spent feed stops
  // re-triggering fetches for content that isn't there.
  useEffect(() => {
    const el = sentinelRef.current;
    const root = containerRef.current;
    if (!el || !root || exhausted) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        if (isProfileMode && profileAvitag) void loadMoreUserSpots(profileAvitag);
        else if (!isProfileMode) void loadMore();
      },
      { root, rootMargin: "0px 0px 200% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore, loadMoreUserSpots, isProfileMode, profileAvitag, exhausted, spots.length]);

  // One /view call per genuine activation — fires when a card transitions
  // INTO being the active one, not on every intersection flicker or re-
  // render while it stays active.
  useEffect(() => {
    if (!activeId || activeId === lastViewedRef.current) return;
    lastViewedRef.current = activeId;
    recordView(activeId);
  }, [activeId, recordView]);

  const handlePosted = useCallback(
    (post: Spot) => {
      prependSpot(post);
      setComposeOpen(false);
      // A brand-new post belongs on the real global feed, not spliced into
      // someone else's profile-scoped list — hop back to the plain feed so
      // it lands where it actually makes sense.
      if (isProfileMode) {
        router.push("/spot");
        return;
      }
      // Jump the newly-posted clip into view once it's actually in the DOM.
      requestAnimationFrame(() => {
        containerRef.current?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        setActiveId(post.spot_id);
      });
    },
    [prependSpot, isProfileMode, router],
  );

  const activeSpot = spots.find((s) => s.spot_id === commentsSpotId);

  // Recomputed fresh every render, never cached in state — resolving by id
  // (not a stored index) is what keeps this correct across prependSpot()
  // shifting every existing card's position by one when a new post lands
  // at the top. -1 (activeId not resolved yet, e.g. the very first paint
  // before the effect above sets it) falls back to `i` itself, which
  // treats index 0 as distance 0 — the right answer for that transient
  // frame anyway, since activeId is about to become spots[0]'s id.
  const activeIndex = spots.findIndex((s) => s.spot_id === activeId);

  return (
    <AppShell variant="feed">
      <div
        className="flex w-full overflow-hidden bg-black"
        // 100dvh only until the first real measurement lands (see
        // useRealViewportHeight's own doc).
        style={{ height: viewportHeight ? `${viewportHeight}px` : "100dvh" }}
      >
        {/* Only shown when this screen was reached from a profile's Spot
            grid (see the `back` query param's own doc above) — a plain
            global-feed visit or an external share link never carries it, so
            this never shows there. `fixed`, not `absolute` — this needs to
            stay pinned to the true viewport corner regardless of which
            card's own (per-card `relative`) box happens to be the nearest
            positioned ancestor. Left side, mirroring where a back control
            sits everywhere else in the app (ProfileView's own header,
            Settings) — the top-right corner is already the mute button's
            spot. router.back(), not router.push(backHref): the grid tap
            that opens this screen is always a real forward navigation (see
            ProfileSpotGrid's own <Link>), so the grid is guaranteed to
            already be the previous history entry — going back to it lets
            Next restore that already-rendered page instantly instead of
            treating `backHref` as a brand-new destination and re-running
            the profile page's own server fetch from scratch (visible as a
            fresh loading flash). `backHref` itself is still read only to
            decide whether to show this button at all. */}
        {backHref && (
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Back to grid"
            // md:left-[92px] (80px sidebar + the original 12px edge gap
            // preserved): same bug as ProfileView's own header and
            // SettingsHeader (see those for the full explanation) — `fixed`
            // ignores DesktopSidebarSpacer's reserved flex space entirely,
            // so without this DesktopSidebar covered this button outright
            // on desktop. Static offset, not the reactive sidebar width:
            // Spot never triggers the feed-only expanded case.
            className="fixed left-3 md:left-[92px] top-[calc(1.25rem+env(safe-area-inset-top,0px))] z-30 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {loading && spots.length === 0 ? (
          // Never a bare spinner — loading starts true in spotStore's own
          // initial state (not just once fetchFeed's effect fires), so
          // this is what's on screen from the very first paint, closing
          // the gap that used to briefly show "No Spots yet" before the
          // first fetch had even started.
          <VideoFeedSkeleton />
        ) : error && spots.length === 0 ? (
          // The fetch itself failed — genuinely different from "confirmed
          // zero spots" below, and was previously indistinguishable from
          // it (a dead backend read exactly like an empty feed).
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-8 text-center">
            <RefreshCw className="h-8 w-8 text-white/60" />
            <span className="font-nunito text-sm font-bold text-white">Abeg we no fit load Spot — check your connection.</span>
            <button
              type="button"
              onClick={() => (isProfileMode && profileAvitag ? void fetchUserSpots(profileAvitag) : void fetchFeed())}
              className="mt-1 rounded-full bg-brand px-5 py-2.5 font-nunito text-[13px] font-extrabold text-white"
            >
              Try again
            </button>
          </div>
        ) : spots.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-8 text-center">
            <span className="font-nunito text-sm font-bold text-white">No Spots yet</span>
            {/* Only makes sense as an invitation on the real global feed —
                a scoped, empty view into someone else's Spot grid isn't
                "yours" to fill. */}
            {!isProfileMode && (
              <>
                <span className="font-nunito text-[12.5px] text-white/60">Be the first to drop one</span>
                <button
                  type="button"
                  onClick={() => setComposeOpen(true)}
                  className="mt-3 rounded-full bg-brand px-5 py-2.5 font-nunito text-[13px] font-extrabold text-white"
                >
                  Record a Spot
                </button>
              </>
            )}
          </div>
        ) : (
          <div
            ref={containerRef}
            // overflow-x-hidden is a second, independent line of defense on
            // top of each card's own overflow-hidden.
            className="relative h-full w-full flex-1 snap-y snap-mandatory overflow-y-auto overflow-x-hidden overscroll-y-contain"
          >
            {spots.map((v, i) => (
              <div key={v.spot_id} data-video-id={v.spot_id} className="h-full w-full snap-start snap-always">
                <VideoCard
                  video={v}
                  active={v.spot_id === activeId}
                  distance={activeIndex === -1 ? i : Math.abs(i - activeIndex)}
                  muted={muted}
                  myImageUrl={myImageUrl}
                  onToggleMute={() => setMuted((m) => !m)}
                  onLike={() => void toggleLike(v.spot_id)}
                  onCompose={() => setComposeOpen(true)}
                  onOpenComments={() => setCommentsSpotId(v.spot_id)}
                  onShare={() => void shareSpot(v.spot_id, v.caption, (platform) => void shareAction(v.spot_id, platform))}
                  // reportAction() rejects on failure (see spotStore's own
                  // doc — it rolls the optimistic my_report flag back and
                  // throws). VideoCard's own report modal now awaits this
                  // directly and shows the real error via its ErrorModal
                  // (e.g. "You cannot report your own spot"), so this no
                  // longer needs to swallow it itself.
                  onFlag={(reason) => reportAction(v.spot_id, reason)}
                  onDelete={() => removeSpot(v.spot_id)}
                />
              </div>
            ))}
            {!exhausted && <div ref={sentinelRef} aria-hidden className="h-1 w-full" />}
          </div>
        )}

        <CreateVideoSheet open={composeOpen} onClose={() => setComposeOpen(false)} onPosted={handlePosted} />
        <LifeSpotSheet
          open={!!commentsSpotId}
          onClose={() => setCommentsSpotId(null)}
          spotId={commentsSpotId}
          author={{ avitag: activeSpot?.avitag, name: activeSpot?.first_name, imageUrl: activeSpot?.image_url, campus: activeSpot?.campus_tag, major: activeSpot?.major_tag }}
        />
      </div>
    </AppShell>
  );
}

/** useSearchParams() (see VideoFeedContentInner's own profile-mode doc) needs
 * a Suspense boundary around whatever reads it — same pattern
 * ResetPasswordForm.tsx already uses. VideoFeedSkeleton as the fallback, not
 * null — this screen already has a purpose-built loading skeleton, so the
 * brief gap before searchParams resolves shows that instead of a blank
 * flash. */
export function VideoFeedContent() {
  return (
    <Suspense
      fallback={
        <AppShell variant="feed">
          <div className="flex h-dvh w-full overflow-hidden bg-black">
            <VideoFeedSkeleton />
          </div>
        </AppShell>
      }
    >
      <VideoFeedContentInner />
    </Suspense>
  );
}
