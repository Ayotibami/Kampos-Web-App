"use client";

import { memo, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "framer-motion";
import Lottie from "lottie-react";
import { REACTION_ANIMATIONS } from "@/lib/reactionAnimations";
import { GistMediaOverlay } from "./GistMediaOverlay";
import { ShortGist, PopActionButton, RepostThreadLine } from "./GistCard";
import { ExpandableText, MediaBlock, SHORT_TEXT } from "./GistMediaGrid";
import { PollBlock } from "./PollBlock";
import { ReplayCard } from "@/components/replay/ReplayCard";
import { parseReplay } from "@/lib/replay";
import { ReactionButton } from "./ReactionButton";
import { ReportModal } from "./ReportModal";
import { ShareModal } from "./ShareModal";
import { ErrorModal, ConfirmModal } from "@/components/ui/FeedbackModal";
import { apiErrorMessage } from "@/lib/api";
import { useGistStore, isPendingGistId, notifyActionSucceeded, notifyActionFailed } from "@/stores/gistStore";
import { PendingBadge } from "./PendingBadge";
import { useAuthStore } from "@/stores/authStore";
import { requireAuth } from "@/lib/requireAuth";
import { useIsMobile } from "@/lib/useIsMobile";
import {
  ShareIconFill,
  FlagIconFill,
  DotsIconFill,
  ReactionIconFill,
  ViewIconFill,
  CommentIconFill,
  EditIconFill,
  DeleteIconFill,
  AnonymousIconFill,
  RepostIconFill,
} from "@/components/ui/icons";
import type { Gist, ReactionType } from "@/types";
import { friendlyDateTime, compactNumber } from "@/lib/format";
import { playSound } from "@/lib/sounds";

// A single photo/video keeps its own real proportions instead of being
// force-cropped — max-h-[420px] below (on both the image and video tiles)
// is the one number stopping an extreme panorama or a very tall portrait
// from taking over the list; everything under it just renders at its
// natural size. Written as a literal class, not interpolated from a
// constant — Tailwind resolves arbitrary values at build time by scanning
// for literal strings, so a template-literal class name here would
// silently never generate the CSS.

// Width:height below this, even after the 420px height cap, renders as an
// uncomfortably thin sliver with a lot of bare card beside it — a mild crop
// down to a normal 3:4 portrait reads better than an accurate but oddly
// narrow rectangle. Deliberately looser than it might seem: 9:16 (0.5625)
// is one of the single most common shapes for phone-shot video/photos
// today (Reels/Stories-style), not an outlier — the threshold sits just
// under it so that completely normal ratio still renders fully natural,
// and only genuinely unusual content (a scrolling screenshot, a receipt,
// anything narrower than roughly 9:20) gets cropped. There's no way to
// know this ahead of time from the gist payload alone (no stored
// width/height), so MediaTile/VideoTile measure the real element once it
// loads and only switch to the cropped layout past this point.
// Controlled dialog, same reasoning as FeedContent.tsx's own dynamic()
// calls — pulls the compose/edit sheet (+ its nested GiphyPicker/
// WebcamCapture) out of the profile page's main chunk. Lottie stays eager
// here on purpose — unlike GistCard.tsx's single, always-gated burst
// usage, this file also has always-visible resting-state Lottie icons
// (the mobile satellite cluster, the reaction hero icon) that render as
// part of every card's default paint; lazy-loading those would show a
// blank gap on first load instead of the icon.
const CreateGistSheet = dynamic(() => import("./CreateGistSheet").then((m) => m.CreateGistSheet), {
  ssr: false,
});

// Mobile's own reaction set — same 5 as everywhere else, just listed here
// once since the mobile picker below needs to loop over them itself
// (ReactionButton, used on desktop, already has its own copy of this).
const MOBILE_REACTIONS: ReactionType[] = [
  "LIKE",
  "LOVE",
  "FIRE",
  "SAD",
  "LAUGH",
];

// The trigger's resting look is a direct copy of MobileReactionBadge's own
// hero+orbit — same sizes, same math — since it's meant to read as the
// same mobile reaction identity as the feed, just opening a different
// picker (centered on this card, not a tray) when tapped. See
// MobileReactionBadge.tsx for the original numbers/reasoning.
const MOBILE_HERO_SIZE = 34;
const MOBILE_SATELLITE_SIZE = 20;
const MOBILE_ORBIT_RADIUS = 17;
function mobileOrbitPositions(count: number, startDeg = 45) {
  const step = 360 / count;
  return Array.from({ length: count }, (_, i) => {
    const rad = ((startDeg + i * step) * Math.PI) / 180;
    return {
      x: Math.cos(rad) * MOBILE_ORBIT_RADIUS,
      y: Math.sin(rad) * MOBILE_ORBIT_RADIUS,
    };
  });
}

/**
 * A gist, adapted for the profile page's vertical scrolling list — same
 * data, same actions (react/edit/delete/report/share), same GistMediaOverlay
 * for the bigger view, but laid out for "sits in a list among other rows"
 * instead of GistCard's "fills one fixed-height swipe-stack slot":
 *
 *  - Header is just the timestamp + menu — the poster's own profile already
 *    shows their avatar/name/tags once, up top, so repeating it per gist
 *    here would just be noise.
 *  - Text-only short gists still get the feed's colored "hero" treatment
 *    (see ShortGist) — same component, sized to its own content here
 *    instead of a fixed viewport slot.
 *  - Longer text clamps with a "…more" that expands in place and stays
 *    open — no navigating away to read the rest.
 *  - Media sits BELOW the text (Twitter-style), not behind it — the
 *    feed's WhatsApp-style caption-burned-on-photo look is built for a
 *    full-bleed slot this card doesn't have.
 *  - No tap-to-open-the-full-gist-view: a plain tap does nothing here on
 *    purpose, everything (reading, reacting, watching) happens right in the
 *    list. Double-tap-to-react still works, same as the feed, just scoped
 *    off the media block (which already has its own tap meanings) the same
 *    way the feed already scopes it off media gists entirely.
 */
export const ProfileGistCard = memo(function ProfileGistCard({
  gist,
  active,
  onToggleComments,
  onDeleted,
  onDeleteFailed,
  onEdited,
  onReposted,
}: {
  gist: Gist;
  /** True while the desktop comment panel is open AND currently showing
   * this gist — lights up the comment button's own ring (see the footer)
   * so it's obvious which card the panel refers to. */
  active?: boolean;
  /** Fires when the comment button (see the footer) is tapped — the
   * profile page owns whether the panel is open at all and which gist
   * it's showing, this card doesn't track that itself. */
  onToggleComments?: () => void;
  /** Fires the instant delete is confirmed, before the request even goes
   * out — the profile page owns the gist list, not this card, same
   * reasoning as GistCard's own onDeleted/onEdited. This card's own
   * instance unmounts almost immediately after. */
  onDeleted?: (gistId: string) => void;
  /** Fires if that delete then actually fails — the profile page
   * re-inserts the gist it just optimistically removed. Failure itself is
   * announced via a global toast (notifyActionFailed), not a local error
   * state, since this component is already unmounted by the time this
   * fires. */
  onDeleteFailed?: (gist: Gist) => void;
  onEdited?: (gist: Gist) => void;
  /** Fires with the fresh Yarn back gist once it's actually posted — same
   * "the caller owns the list" reasoning as onEdited. */
  onReposted?: (gist: Gist) => void;
}) {
  const reactGist = useGistStore((s) => s.react);
  const unreactGist = useGistStore((s) => s.unreact);
  const report = useGistStore((s) => s.report);
  const removeGist = useGistStore((s) => s.remove);
  const shareGist = useGistStore((s) => s.share);
  const avitag = useAuthStore((s) => s.avitag);

  const [showActions, setShowActions] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(!!gist.my_report);
  const [showEdit, setShowEdit] = useState(false);
  const [showYarnBack, setShowYarnBack] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [reportError, setReportError] = useState<string>();
  const [reactError, setReactError] = useState<string>();
  const [overlayIndex, setOverlayIndex] = useState<number | null>(null);
  const [overlayStartTime, setOverlayStartTime] = useState(0);
  // Ref that VideoTile populates with get/seek functions so the overlay
  // can hand off the playback position seamlessly — card → overlay → card.
  const videoSyncRef = useRef<{
    getCurrentTime: () => number;
    seek: (time: number) => void;
  } | null>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const hasMedia = !!gist.media && gist.media.length > 0;
  const hasPoll = !!gist.poll;
  const isOwn = gist.avitag === avitag;
  // A poll always gets the plain text treatment, never the colored hero
  // box — see FeedGistCard's own identical rule for the same reasoning.
  const short = (gist.gist_text?.length ?? 0) < SHORT_TEXT && !hasMedia && !hasPoll;
  // Still sitting in the offline queue, not a real gist on the server yet
  // — same reasoning as GistCard's own isPending (see its comment there).
  // Missing here until now was a real gap: byUser() overlays a pending
  // gist onto your own profile the exact same way list() overlays it onto
  // the feed, but nothing here was guarding react/share against it, so
  // tapping either would have hit the backend with an id that doesn't
  // exist — a confusing raw error instead of GistCard's friendly one.
  const isPending = isPendingGistId(gist.gist_id);

  // Double-tap-to-react — same 300ms window as the feed. Excludes buttons/
  // links AND anything inside the media block (`[data-media-block]`), which
  // already has its own tap meanings (open bigger / play-pause) — same
  // reasoning GistCard uses to keep double-tap off media gists entirely,
  // just scoped to the media itself here instead of the whole card, since
  // media no longer covers the whole body.
  const lastTapRef = useRef(0);
  const [reactTrigger, setReactTrigger] = useState<{
    type: ReactionType;
    nonce: number;
  } | null>(null);
  const [centerBurst, setCenterBurst] = useState<{
    id: number;
    type: ReactionType;
  } | null>(null);
  // Shared by handleDoubleTapReact below AND MediaBlock's own
  // onDoubleTapReact (see GistMediaGrid.tsx's useDelayedTapAction) — same
  // factoring reasoning as FeedGistCard's own triggerLoveReact.
  const triggerLoveReact = () => {
    const now = Date.now();
    if (!requireAuth("react to gists")) return;
    setReactTrigger({ type: "LOVE", nonce: now });
    setCenterBurst({ id: now, type: "LOVE" });
  };
  const handleDoubleTapReact = (e: React.MouseEvent) => {
    if (
      (e.target as HTMLElement).closest(
        "button, a, input, textarea, [data-media-block]",
      )
    )
      return;
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      lastTapRef.current = 0;
      triggerLoveReact();
    } else {
      lastTapRef.current = now;
    }
  };

  // Left-hand metrics row's reactions_count, same fix as GistCard's own
  // version — see its comment for the full reasoning. `localReaction`
  // tracks "have I reacted" independent of which UI actually triggered it
  // (desktop's ReactionButton or the mobile picker below both call
  // handleReact/handleUnreact), and the delta reset happens during render
  // (not in a useEffect) specifically to avoid the "1 → 2 → 1" flicker.
  const [localReaction, setLocalReaction] = useState<ReactionType | null>(
    gist.my_reaction ?? null,
  );
  const [reactionDelta, setReactionDelta] = useState(0);

  useEffect(() => {
    setLocalReaction(gist.my_reaction ?? null);
  }, [gist.my_reaction]);

  const prevReactionsCountRef = useRef(gist.counts?.reactions_count);
  if (prevReactionsCountRef.current !== gist.counts?.reactions_count) {
    prevReactionsCountRef.current = gist.counts?.reactions_count;
    if (reactionDelta !== 0) setReactionDelta(0);
  }

  const handleReact = async (type: ReactionType) => {
    if (isPending) {
      setReactError("Still saving — this'll be reactable once it's done posting.");
      return;
    }
    const isFirstReaction = localReaction === null;
    setLocalReaction(type);
    if (isFirstReaction) setReactionDelta((d) => d + 1);
    // Fires right alongside the optimistic update above, not after the
    // network round trip — the tap itself is "the action performed".
    playSound("pop");
    try {
      await reactGist(gist.gist_id, type);
    } catch (err) {
      setLocalReaction(gist.my_reaction ?? null);
      if (isFirstReaction) setReactionDelta((d) => d - 1);
      setReactError(apiErrorMessage(err, "Failed to react — try again"));
    }
  };

  const handleUnreact = async () => {
    if (isPending) return;
    const hadReaction = localReaction !== null;
    setLocalReaction(null);
    if (hadReaction) setReactionDelta((d) => d - 1);
    try {
      await unreactGist(gist.gist_id);
    } catch (err) {
      setLocalReaction(gist.my_reaction ?? null);
      if (hadReaction) setReactionDelta((d) => d + 1);
      setReactError(
        apiErrorMessage(err, "Failed to remove reaction — try again"),
      );
    }
  };

  // Mobile's own reaction picker — desktop keeps the row (ReactionButton,
  // self-contained, unchanged below). A row of 5 emoji-with-counts is wide;
  // fine next to nothing else, too wide next to the comment button this
  // footer also needs on the narrowest phones. Instead: a small trigger in
  // the footer, and on tap the 5 reactions pop out centered over the
  // card's own body — never off-screen, never overlapping a neighboring
  // card the way a tray rising off the trigger itself could on a short
  // card. State lives here (not in a separate component) because the
  // trigger (footer) and the picker overlay (over the body) render in two
  // different places in the tree and need to share it.
  const isMobile = useIsMobile();
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [mobileActive, setMobileActive] = useState<ReactionType | null>(
    gist.my_reaction ?? null,
  );
  const [mobileDelta, setMobileDelta] = useState<
    Partial<Record<ReactionType, number>>
  >({});
  // Same fix as MobileReactionBadge/ReactionButton — gist.counts.reactions_by_type
  // gets a new object reference on EVERY counts:updated broadcast for this
  // gist, including ones about a view/share/comment that have nothing to
  // do with reactions (the backend always includes the full breakdown
  // regardless of what changed). Clearing on any reference change would
  // wipe a still-pending optimistic bump early if one of those unrelated
  // broadcasts landed first, so this clears per-type — only for whichever
  // type's real number actually moved, which also correctly handles a
  // same-total type switch (both halves move, both clear) without
  // touching an untouched type. During render, not in a useEffect: an
  // effect would still commit one visible frame with the fresh prop AND
  // the stale delta added together first (the "1 → 2 → 1" flicker) before
  // fixing itself a tick later.
  const prevReactionsByTypeRef = useRef(gist.counts?.reactions_by_type);
  if (prevReactionsByTypeRef.current !== gist.counts?.reactions_by_type) {
    const prevByType = prevReactionsByTypeRef.current;
    const nowByType = gist.counts?.reactions_by_type;
    prevReactionsByTypeRef.current = nowByType;
    let changed = false;
    const next: typeof mobileDelta = {};
    for (const type of MOBILE_REACTIONS) {
      const delta = mobileDelta[type];
      if (!delta) continue;
      if ((prevByType?.[type] ?? 0) === (nowByType?.[type] ?? 0)) {
        next[type] = delta;
      } else {
        changed = true;
      }
    }
    if (changed) setMobileDelta(next);
  }
  const mobileCountFor = (type: ReactionType) =>
    Math.max(
      0,
      (gist.counts?.reactions_by_type?.[type] ?? 0) + (mobileDelta[type] ?? 0),
    );
  // The trigger's satellites are whichever reactions AREN'T the active one
  // (already shown as the hero) — same exclusion MobileReactionBadge uses.
  const mobileRestReactions = MOBILE_REACTIONS.filter(
    (t) => t !== mobileActive,
  );
  const mobileOrbitPos = mobileOrbitPositions(mobileRestReactions.length);

  const handleMobilePick = (type: ReactionType) => {
    if (!requireAuth("react to gists")) return;
    if (mobileActive === type) {
      setMobileDelta((p) => ({ ...p, [type]: (p[type] ?? 0) - 1 }));
      setMobileActive(null);
      handleUnreact();
    } else {
      // Date.now() here is just a unique key for the burst animation (see
      // GistCard's own identical use for the same purpose) — genuinely
      // fine to call from an event handler, the compiler's purity check is
      // just conservative about it regardless of call site.
      // eslint-disable-next-line react-hooks/purity
      const burstId = Date.now();
      setMobileDelta((p) => ({
        ...p,
        ...(mobileActive ? { [mobileActive]: (p[mobileActive] ?? 0) - 1 } : {}),
        [type]: (p[type] ?? 0) + 1,
      }));
      setMobileActive(type);
      handleReact(type);
      setCenterBurst({ id: burstId, type });
    }
    setMobilePickerOpen(false);
  };

  // Double-tap (see handleDoubleTapReact above) only ever drives
  // ReactionButton's externalTrigger prop on desktop — that component
  // isn't mounted on mobile at all, so this mirrors the same sync for the
  // picker's own local state here. Guarded to mobile only: without that,
  // this would ALSO fire alongside ReactionButton's own identical
  // externalTrigger effect on desktop, double-submitting the same react.
  useEffect(() => {
    if (!isMobile || !reactTrigger) return;
    if (mobileActive === reactTrigger.type) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobileDelta((p) => ({
      ...p,
      ...(mobileActive ? { [mobileActive]: (p[mobileActive] ?? 0) - 1 } : {}),
      [reactTrigger.type]: (p[reactTrigger.type] ?? 0) + 1,
    }));
    setMobileActive(reactTrigger.type);
    handleReact(reactTrigger.type);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reactTrigger, isMobile]);

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/gist/${gist.gist_id}`
      : `/gist/${gist.gist_id}`;
  const SHARE_CAPTION_LIMIT = 200;
  const shareCaption =
    gist.gist_text.length > SHARE_CAPTION_LIMIT
      ? `${gist.gist_text.slice(0, SHARE_CAPTION_LIMIT).trimEnd()}…`
      : gist.gist_text;
  const shareText = `${shareCaption}\n\n${shareUrl}`;

  const handleShare = async () => {
    // The shareUrl above points at /gist/<offline-id>, which doesn't exist
    // server-side yet — nothing to share until this post has actually synced.
    if (isPending) {
      setReactError("Still saving — you can share this once it's done posting.");
      return;
    }
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ text: shareText });
        shareGist(gist.gist_id, "native");
        return;
      }
      setShowShareModal(true);
    } catch {
      /* user cancelled the share sheet — not an error */
    }
  };

  const handleReport = async (reason: string) => {
    setReporting(true);
    try {
      await report(gist.gist_id, reason);
      setReported(true);
      setShowReportModal(false);
    } catch (err) {
      setReportError(apiErrorMessage(err, "Failed to report this gist"));
    } finally {
      setReporting(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    // Fires immediately — the profile page drops this gist from its list
    // right away, so this instance unmounts almost immediately after. The
    // sound fires right alongside it instead of waiting on the network.
    onDeleted?.(gist.gist_id);
    playSound("delete");
    try {
      await removeGist(gist.gist_id);
      notifyActionSucceeded("deleted");
    } catch {
      // This component is already unmounted (or about to be) by now, so a
      // local error state would never actually be seen — the profile page
      // re-inserts the gist and a global toast explains what happened.
      onDeleteFailed?.(gist);
      notifyActionFailed("deleted");
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (!showActions) return;
    const onClick = (e: MouseEvent) => {
      if (
        actionsRef.current &&
        !actionsRef.current.contains(e.target as Node)
      ) {
        setShowActions(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [showActions]);

  // Same "click outside closes it" pattern as the actions menu above — the
  // reaction picker's own backdrop already closes it for a tap anywhere
  // WITHIN this card, but with many of these cards in a list, tapping a
  // DIFFERENT card's trigger is a click entirely outside this one's own
  // DOM, which the backdrop alone never sees. Without this, opening a
  // second card's picker left the first one's still open underneath.
  useEffect(() => {
    if (!mobilePickerOpen) return;
    const onClick = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setMobilePickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [mobilePickerOpen]);

  // Same reachable-only-via-a-shared-link exception as GistCard — see its
  // own comment. Kept here too since this card can render a REJECTED gist
  // the exact same way if this list is ever reused somewhere that exception
  // applies.
  if (gist.gist_status === "REJECTED") {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-[26px] border border-line bg-surface-2 p-8 text-center shadow-sm">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-danger/10 text-danger">
          <FlagIconFill size={24} weight="fill" />
        </div>
        <p className="font-nunito text-sm font-semibold text-ink">
          This gist has been removed
        </p>
        <p className="max-w-xs font-nunito text-xs text-muted">
          It went against Kampos&apos; community guidelines.
        </p>
      </div>
    );
  }

  return (
    // border + shadow (not just the feed card's own faint inset highlight)
    // — surface-2 (#fff) sits only a hair off surface (#fcfcff) in light
    // mode, invisible on its own with nothing else on the page to break it
    // up the way the feed's full-bleed stack card has. Dark mode's two
    // tokens are already far enough apart that this isn't an issue there,
    // but the border/shadow read fine either way, so no dark: override.
    <div
      ref={cardRef}
      className="relative rounded-[26px] border border-line bg-surface-2 shadow-sm"
    >
      {/* Header — just the timestamp + menu, not the poster's identity
          again (see the component doc comment above). */}
      <div className="flex items-center justify-between px-4 pt-3.5">
        <span className="font-nunito text-xs font-semibold text-faint md:text-[13px]">
          {friendlyDateTime(gist.created_at)}
        </span>

        <div className="flex shrink-0 items-center gap-2">
          {/* Only ever reachable when isOwn is also true — a non-owner's
              listByUser request never even receives an anonymous row at
              all (see gist.repo.ts's listByUser), so this can't leak
              anything by rendering; isOwn is still checked explicitly so
              intent stays obvious from this line alone. Same violet tone
              as the composer's own badge/explainer modal for this feature,
              distinct from every other feedback color in the app. */}
          {isOwn && gist.is_anonymous && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-[#2a1854]/10 px-1.5 py-0.5 font-nunito text-[10px] font-bold leading-none text-[#6c3fd6] md:text-[11px]">
              <AnonymousIconFill className="h-2.5 w-2.5" />
              Anonymous
            </span>
          )}
          {isPending && <PendingBadge gistId={gist.gist_id} />}
          <div ref={actionsRef} className="relative z-20 shrink-0">
          <motion.button
            type="button"
            aria-label={showActions ? "Close actions" : "More actions"}
            onClick={() => setShowActions((v) => !v)}
            animate={{ rotate: showActions ? 90 : 0 }}
            whileTap={{ scale: 0.88 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-brand/10 text-brand transition hover:bg-brand/20"
          >
            <DotsIconFill size={14} weight="fill" />
          </motion.button>

          <AnimatePresence>
            {showActions && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.1, staggerChildren: 0.035 }}
                className="absolute top-full right-0 z-30 mt-2 flex flex-col items-end gap-1.5"
              >
                <PopActionButton
                  label="Share"
                  onClick={handleShare}
                  icon={<ShareIconFill size={17} weight="fill" />}
                />
                {isOwn ? (
                  <>
                    <PopActionButton
                      label="Edit"
                      onClick={() => {
                        setShowEdit(true);
                        setShowActions(false);
                      }}
                      icon={<EditIconFill size={17} weight="fill" />}
                    />
                    <PopActionButton
                      label="Delete"
                      onClick={() => {
                        setShowDeleteConfirm(true);
                        setShowActions(false);
                      }}
                      icon={<DeleteIconFill size={17} weight="fill" />}
                      variant="danger"
                    />
                  </>
                ) : (
                  <PopActionButton
                    label="Report"
                    onClick={() => {
                      if (reported) return;
                      if (!requireAuth("report gists")) return;
                      setShowReportModal(true);
                      setShowActions(false);
                    }}
                    icon={<FlagIconFill size={17} weight="fill" />}
                    disabled={reported}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Body — a plain tap does nothing (no navigation), double-tap
          reacts. Text first, media (if any) below it. */}
      <div
        onClick={handleDoubleTapReact}
        className={gist.quoted_gist_id ? "relative pt-2.5" : "relative px-4 pt-2.5"}
      >
        {(() => {
          const replayData = parseReplay(gist.replay);
          const content = replayData ? (
            <ReplayCard gist={gist} />
          ) : (
            <>
              {short ? (
                <ShortGist
                  text={gist.gist_text}
                  colorKey={gist.color_key}
                  fallbackSeed={gist.gist_id}
                />
              ) : (
                gist.gist_text && <ExpandableText text={gist.gist_text} />
              )}

              {hasPoll && <PollBlock gistId={gist.gist_id} poll={gist.poll!} />}

              {hasMedia && (
                <MediaBlock
                  media={gist.media!}
                  onOpenOverlay={(index) => {
                    setOverlayStartTime(videoSyncRef.current?.getCurrentTime() ?? 0);
                    setOverlayIndex(index);
                  }}
                  overlayOpen={overlayIndex !== null}
                  videoSyncRef={videoSyncRef}
                  onDoubleTapReact={triggerLoveReact}
                  // Same as the main feed (see FeedGistCard): phone-size screens
                  // only, edge to edge across the card, two stay side by side.
                  // A repost's own media is indented inside RepostThreadLine, so
                  // it keeps the old look.
                  fullBleed={isMobile && !gist.quoted_gist_id}
                />
              )}
            </>
          );
          // Same reply-thread treatment as FeedGistCard — see
          // RepostThreadLine's own doc.
          return gist.quoted_gist_id ? (
            <RepostThreadLine quotedGist={gist.quoted_gist ?? null}>{content}</RepostThreadLine>
          ) : (
            content
          );
        })()}

        <AnimatePresence>
          {centerBurst && (
            <motion.div
              key={centerBurst.id}
              aria-hidden
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
              initial={{ opacity: 0, scale: 0.4 }}
              animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.15, 1, 0.9] }}
              transition={{
                duration: 0.9,
                times: [0, 0.25, 0.7, 1],
                ease: "easeOut",
              }}
              onAnimationComplete={() => setCenterBurst(null)}
            >
              <Lottie
                animationData={REACTION_ANIMATIONS[centerBurst.type]}
                loop={false}
                autoplay
                className="h-28 w-28 drop-shadow-2xl"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Footer — date/reactions/views/shares on the left (flex-nowrap +
          this cluster's own overflow-x-auto mirrors GistCard's own footer:
          on the narrowest phones, letting stats scroll keeps the row on the
          right from ever being squeezed or wrapped onto its own line), the
          reaction row plus the comment toggle on the right. Comments moved
          OUT of this stats cluster into their own button — it's not just a
          count here, it's what opens/closes the desktop comment panel (see
          ProfileView), so it needs to be a real tappable target, not a
          plain stat. */}
      <div className="relative mt-2 flex flex-nowrap items-center justify-between gap-x-3 gap-y-1 border-t border-line/40 px-4 pb-3.5 pt-2.5">
        <div className="no-scrollbar flex min-w-0 items-center gap-3 overflow-x-auto text-faint">
          <span className="flex shrink-0 items-center gap-1 font-nunito text-xs md:text-[13px]">
            <ReactionIconFill size={14} weight="regular" />
            {compactNumber((gist.counts?.reactions_count ?? 0) + reactionDelta)}
          </span>
          <span className="flex shrink-0 items-center gap-1 font-nunito text-xs md:text-[13px]">
            <ViewIconFill size={14} weight="regular" />
            {compactNumber(gist.counts?.views_count)}
          </span>
          <span className="flex shrink-0 items-center gap-1 font-nunito text-xs md:text-[13px]">
            <ShareIconFill size={14} weight="regular" />
            {compactNumber(gist.counts?.shares_count)}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!requireAuth("yarn back gists")) return;
              setShowYarnBack(true);
            }}
            aria-label="Yarn back this gist"
            className="flex shrink-0 items-center gap-1 rounded-full bg-brand px-2.5 py-1.5 text-white shadow-sm shadow-brand/30 transition"
          >
            <RepostIconFill className="h-3.5 w-3.5" weight="fill" />
            {!!gist.counts?.reposts_count && (
              <span className="font-nunito text-[11px] font-bold leading-none tabular-nums">
                {compactNumber(gist.counts.reposts_count)}
              </span>
            )}
          </button>
          {isMobile ? (
            // Exact copy of MobileReactionBadge's resting look (hero +
            // orbiting satellites) — see the MOBILE_HERO_SIZE/etc constants
            // above. Only what tapping the hero opens differs (the
            // centered-on-card picker above, not an upward tray).
            <div
              className="relative shrink-0"
              style={{
                width: MOBILE_ORBIT_RADIUS * 2 + MOBILE_SATELLITE_SIZE,
                height: MOBILE_ORBIT_RADIUS * 2 + MOBILE_SATELLITE_SIZE,
              }}
            >
              {mobileRestReactions.map((type, i) => (
                <div
                  key={type}
                  className="absolute flex items-center justify-center rounded-full bg-surface-2 shadow-sm shadow-black/10 ring-1 ring-line/60"
                  style={{
                    height: MOBILE_SATELLITE_SIZE,
                    width: MOBILE_SATELLITE_SIZE,
                    left: `calc(50% + ${mobileOrbitPos[i].x}px)`,
                    top: `calc(50% + ${mobileOrbitPos[i].y}px)`,
                    transform: "translate(-50%, -50%)",
                    zIndex: 10,
                  }}
                >
                  <Lottie
                    animationData={REACTION_ANIMATIONS[type]}
                    loop={false}
                    autoplay={false}
                    className="h-4 w-4"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() => setMobilePickerOpen((v) => !v)}
                aria-label="React to this gist"
                aria-expanded={mobilePickerOpen}
                className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-surface-2 shadow-md shadow-black/15 ring-2 ring-brand/40 transition-transform active:scale-95"
                style={{
                  height: MOBILE_HERO_SIZE,
                  width: MOBILE_HERO_SIZE,
                  zIndex: 20,
                }}
              >
                <motion.span
                  key={mobileActive ?? "none"}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 500, damping: 20 }}
                  className="flex items-center justify-center"
                >
                  {mobileActive ? (
                    <Lottie
                      animationData={REACTION_ANIMATIONS[mobileActive]}
                      loop={false}
                      autoplay={false}
                      className="h-5 w-5"
                    />
                  ) : (
                    <ReactionIconFill
                      className="h-4 w-4 text-faint"
                      weight="regular"
                    />
                  )}
                </motion.span>
              </button>
            </div>
          ) : (
            <ReactionButton
              onReact={handleReact}
              onUnreact={handleUnreact}
              counts={gist.counts?.reactions_by_type}
              initialActive={gist.my_reaction}
              externalTrigger={reactTrigger}
              onReacted={(type) => setCenterBurst({ id: Date.now(), type })}
              guardClick={() => requireAuth("react to gists")}
            />
          )}
          {/* Same solid brand-filled look as the feed's own mobile
              icon+count comment trigger (FeedContent.tsx) — icon and count
              side by side here instead of stacked, since this sits in a
              row next to the reactions rather than alone in a bottom bar.
              The extra ring when `active` is the only cue that this
              specific gist is the one currently showing in the panel — the
              button itself looks the same whether the panel is open on a
              DIFFERENT gist or closed entirely, on purpose: what matters
              here is "is it open for THIS one," not "is it open at all". */}
          <button
            type="button"
            onClick={onToggleComments}
            aria-label={active ? "Hide comments" : "View comments"}
            aria-pressed={active}
            className={`flex shrink-0 items-center gap-1 rounded-full bg-brand px-2.5 py-1.5 text-white shadow-sm shadow-brand/30 transition ${
              active ? "ring-2 ring-brand-accent" : ""
            }`}
          >
            <CommentIconFill className="h-3.5 w-3.5" weight="fill" />
            {!!gist.counts?.comments_count && (
              <span className="font-nunito text-[11px] font-bold leading-none tabular-nums">
                {compactNumber(gist.counts.comments_count)}
              </span>
            )}
          </button>
        </div>
      </div>

      <CreateGistSheet
        open={showEdit}
        onClose={() => setShowEdit(false)}
        editGist={gist}
        onPosted={(fresh) => onEdited?.(fresh)}
      />

      <CreateGistSheet
        open={showYarnBack}
        onClose={() => setShowYarnBack(false)}
        quoteGist={gist}
        onPosted={(fresh) => onReposted?.(fresh)}
      />

      <ConfirmModal
        open={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete this gist?"
        message="This can't be undone — it'll be gone for everyone."
        confirmLabel="Delete"
        icon={<DeleteIconFill size={26} weight="fill" />}
      />

      <ReportModal
        open={showReportModal}
        onClose={() => setShowReportModal(false)}
        onSubmit={handleReport}
        loading={reporting}
      />
      <ShareModal
        open={showShareModal}
        onClose={() => setShowShareModal(false)}
        url={shareUrl}
        text={shareCaption}
        onShared={(platform) => shareGist(gist.gist_id, platform)}
      />
      <ErrorModal
        open={!!reportError}
        onClose={() => setReportError(undefined)}
        message={reportError}
      />
      <ErrorModal
        open={!!reactError}
        onClose={() => setReactError(undefined)}
        message={reactError}
      />

      {/* Mobile reaction picker — a sibling of the header/body/footer here
          (not nested inside the body, where it used to live) specifically
          so `absolute inset-0` resolves against the CARD's own bounds, not
          just the body's — the dimmed backdrop needs to cover the whole
          card (header + footer included), not leave the timestamp/menu row
          and the footer itself sitting uncovered above and below it. Not
          pointer-events-none like centerBurst — this one's interactive.
          Tapping the dimmed backdrop (not one of the 5 buttons) closes it
          without reacting. */}
      <AnimatePresence>
        {mobilePickerOpen && (
          <motion.div
            key="mobile-reaction-picker"
            className="absolute inset-0 z-30 flex items-center justify-center gap-3 rounded-[26px] bg-black/55 backdrop-blur-[1px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setMobilePickerOpen(false)}
          >
            {MOBILE_REACTIONS.map((type, i) => {
              const isActive = type === mobileActive;
              const count = mobileCountFor(type);
              return (
                <motion.button
                  key={type}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleMobilePick(type);
                  }}
                  aria-label={type}
                  aria-pressed={isActive}
                  initial={{ opacity: 0, y: 10, scale: 0.5 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.5 }}
                  transition={{
                    type: "spring",
                    stiffness: 420,
                    damping: 22,
                    delay: i * 0.03,
                  }}
                  className="flex flex-col items-center gap-1"
                >
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 shadow-lg shadow-black/25 ring-2 ${
                      isActive ? "ring-brand" : "ring-white/20"
                    }`}
                  >
                    <Lottie
                      animationData={REACTION_ANIMATIONS[type]}
                      loop
                      autoplay
                      className="h-6 w-6"
                    />
                  </span>
                  {count > 0 && (
                    <span className="font-nunito text-[10px] font-bold text-white">
                      {compactNumber(count)}
                    </span>
                  )}
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {hasMedia && overlayIndex !== null && (
          <GistMediaOverlay
            media={gist.media!}
            startIndex={overlayIndex}
            startTime={overlayStartTime}
            onClose={(currentTime) => {
              if (currentTime !== undefined && videoSyncRef.current) {
                videoSyncRef.current.seek(currentTime);
              }
              setOverlayIndex(null);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
});
