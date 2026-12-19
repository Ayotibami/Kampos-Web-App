"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Modal } from "@/components/ui/Modal";
import { X, Plus, DeleteIconFill, FlameIconFill, Heart, CommentIconFill, MuteIconFill, VolumeIconFill } from "@/components/ui/icons";
import { HotCommentSheet } from "./HotCommentSheet";
import { ConfirmModal } from "@/components/ui/FeedbackModal";
import { GIST_CARD_PALETTE, gistColorFor } from "@/lib/brand";
import { compactNumber } from "@/lib/format";
import { useVideoSoundStore } from "@/stores/videoSoundStore";
import { mediaVideo, retryVideo, videoHasNoPicture } from "@/lib/media";

export type ViewerPost = {
  id: string;
  /** Shown as an overlay caption on a photo/video post, or as the whole
   * screen for a text-only one. */
  text: string;
  createdAt: number;
  mediaUrl?: string | null;
  mediaKind?: "photo" | "video" | null;
  /** Video only — a real Cloudinary-transformed poster frame (see
   * hot.controller.ts's `thumbnail_url` doc comment), used as the
   * `<video>`'s own `poster` so something real shows the instant the post
   * becomes current instead of a blank/black frame while the clip itself
   * streams in. Never set for a photo or text post. */
  thumbnailUrl?: string | null;
  /** The poster's own pick from GIST_CARD_PALETTE (a raw hex string, same
   * convention hot.controller.ts's GIST_CARD_PALETTE_KEYS validates against
   * — NOT a named GistColorKey like gist posts use). Only ever set for a
   * TEXT post; null for photo/video (their background is the media
   * itself) or for a post composed before this existed. */
  colorKey?: string | null;
  reactionsCount: number;
  viewsCount: number;
  commentsCount: number;
  /** Null (or outside RANK_PILL_MAX) — no rank pill renders for this post
   * at all, same as it genuinely not being one of today's top posts. */
  rank: number | null;
  myReaction: boolean;
};

export type ViewerPerson = {
  avitag: string;
  firstName: string;
  avatarGradient: string;
  posts: ViewerPost[];
  /** Same three identity tags GistCard shows under a poster's name — absent
   * (not just empty) skips that tag entirely, same convention GistCard's
   * own `gist.campus_tag`/`major_tag`/`level` checks use. */
  campusTag?: string | null;
  majorTag?: string | null;
  level?: string | number | null;
  /** Student profiles only, same as campusTag/majorTag/level — absent for
   * a KREATOR/KOMPANY/SCHOOL/IDIOT poster, by design not a bug. Shown in
   * the name-reveal intro only (the viewer's own in-post header stays
   * compact, same as before). */
  bio?: string | null;
};

const HOURS = 60 * 60 * 1000;
const DAY = 24 * HOURS;
// Fixed left/delay spread for the intro's one-shot ember burst — reuses
// globals.css's own .hot-eyebrow-ember keyframe (the same fire-burst the
// rail's "As e dey hot" label plays once per page load), just scattered
// around the avatar instead of the pill, so landing on a new person reads
// as the same lit-match moment rather than a second, unrelated effect.
const INTRO_EMBERS = [-18, -6, 8, 20, -12, 14];
// Text and photo posts both get this flat duration — a video post instead
// runs for its own real length (read from the video element once its
// metadata loads — see videoDurationMs below).
const POST_DURATION_MS = 15_000;
const INTRO_DURATION_MS = 900;
// Roughly a finger's-width of drag before it counts as a swipe rather than
// a stationary tap — same idea as SpotCommentSheet/TrimBar's own drag
// thresholds elsewhere in the app.
const SWIPE_THRESHOLD_PX = 60;
// Below this, a pointerdown is still just the start of a tap, not a hold —
// long enough that a normal tap-to-advance never accidentally pauses.
const HOLD_THRESHOLD_MS = 180;
// Real finger wobble during a stationary hold stays well under this — past
// it, the gesture is travelling, not holding, so the hold timer gets
// cancelled (see handlePointerMove) rather than firing underneath a swipe
// or a slightly unhurried tap.
const HOLD_CANCEL_MOVE_PX = 12;
// A rank pill only ever shows for a post that's genuinely in today's top
// 10 live Hot posts — past this, `rank` is still a real number (the
// backend ranks every live post), it just never earns a pill.
const RANK_PILL_MAX = 10;

// Person-to-person swipe transition — matches GistStackCard's own mobile
// card exactly (useOverscrollNav.ts's EXIT_DISTANCE_PX/COMMIT_EXIT_S, and
// the rotate range GistStackCard's own `rotate` transform uses): well past
// any real device width, so the card is fully gone, not just past the
// visible edge, by the time it's removed.
const PERSON_EXIT_DISTANCE_PX = 700;
const PERSON_EXIT_ROTATE_DEG = 16;

// direction: +1 (next) enters from the right, exits to the left; -1 (prev)
// mirrored. No opacity in either state — the real mobile mechanic never
// fades, it stays fully visible the whole way, which is what makes it read
// as physically sliding rather than crossfading.
const personCardVariants = {
  enter: (dir: number) => ({
    x: dir > 0 ? PERSON_EXIT_DISTANCE_PX : -PERSON_EXIT_DISTANCE_PX,
    rotate: dir > 0 ? PERSON_EXIT_ROTATE_DEG : -PERSON_EXIT_ROTATE_DEG,
  }),
  center: { x: 0, rotate: 0 },
  exit: (dir: number) => ({
    x: dir > 0 ? -PERSON_EXIT_DISTANCE_PX : PERSON_EXIT_DISTANCE_PX,
    rotate: dir > 0 ? -PERSON_EXIT_ROTATE_DEG : PERSON_EXIT_ROTATE_DEG,
  }),
};

function timeAgoLabel(createdAt: number, now: number): string {
  const diff = Math.max(0, now - createdAt);
  const h = Math.floor(diff / HOURS);
  if (h >= 1) return `${h}h`;
  const m = Math.floor(diff / (60 * 1000));
  return `${Math.max(0, m)}m`;
}

// How much longer this post has before it's gone for good — same 24h-from-
// creation math hotStore.ts's own `expiresAt` uses, recomputed here rather
// than threaded through ViewerPost (the viewer already gets `createdAt` and
// already owns a live `now`, so there's nothing a stored expiresAt would
// tell it that this doesn't). Floors at "<1m" instead of ever touching 0 —
// a post that's actually expired doesn't reach the viewer in the first
// place (EDeyHotRail prunes it client-side, same window the backend itself
// enforces), so this is purely cosmetic rounding, never a real countdown.
function expiryLabel(createdAt: number, now: number): string {
  const remaining = Math.max(0, createdAt + DAY - now);
  const h = Math.floor(remaining / HOURS);
  if (h >= 1) return `${h}h`;
  const m = Math.floor(remaining / (60 * 1000));
  return m >= 1 ? `${m}m` : "<1m";
}

// Where a person's stack should open/resume — their first not-yet-seen
// post, so reopening (or swiping back to someone you partly watched)
// continues where you left off instead of always replaying from post 0.
// If every post is already seen, starts over from the beginning — same
// convention IG/WhatsApp Stories use, rather than landing on the last one.
function resumeIndex(posts: ViewerPost[], seenPostIds: Set<string>): number {
  const idx = posts.findIndex((p) => !seenPostIds.has(p.id));
  return idx === -1 ? 0 : idx;
}

/** The "As e dey hot" viewer — Design D (Name Reveal Intro) from the
 * viewer round: landing on a new PERSON plays a brief avatar/name/time
 * moment on a dark backdrop before their content takes over full-screen,
 * same fire-colored segmented bars as the rail's own rings underneath.
 *
 * Mechanics: tap right → next post from this person · tap left → previous
 * post (or previous person's stack, once at their first post) · swipe
 * left/right → jump straight to the next/previous person's whole stack,
 * regardless of which post you were on · hold anywhere → pause the
 * current post's auto-advance.
 *
 * Renders text, photo, or video posts — see ViewerPost. */
export function EDeyHotViewer({
  open,
  people,
  initialIndex,
  initialPostId,
  now,
  seenPostIds,
  onPostViewed,
  onClose,
  myAvitag,
  onAddAnother,
  onDeletePost,
  onReact,
}: {
  open: boolean;
  people: ViewerPerson[];
  initialIndex: number;
  /** The exact post a notification (or any other specific-post deep link)
   * pointed at — landing on the right PERSON via initialIndex isn't
   * enough on its own if they have more than one live post; without this,
   * the viewer falls back to resumeIndex below (that person's own first-
   * unseen post), which is a different post than whatever someone was
   * actually wished/commented/told about. Only consulted on the initial
   * open (see the openKey block below), never while swiping between
   * people mid-session — a swipe is "what's next," not "find that one
   * post again." */
  initialPostId?: string;
  now: number;
  /** Which individual posts have already been viewed — drives both a
   * bar's empty-vs-colored state and where a person's stack resumes. */
  seenPostIds: Set<string>;
  /** Fired for every post the viewer actually lands on (as soon as it
   * becomes current, not once fully watched) — the rail uses this to mark
   * it seen. */
  onPostViewed?: (postId: string) => void;
  onClose: () => void;
  /** Your own avitag — `people` can now mix your own stack in with
   * everyone else's (swiping past the end of your stack continues into
   * the live feed, same as every real Stories app), so onAddAnother/
   * onDeletePost below can no longer be gated by "was this prop passed at
   * all," only by "is the stack CURRENTLY ON SCREEN actually mine." */
  myAvitag?: string;
  /** Renders a "+" next to close, but only while the person currently on
   * screen is you (see myAvitag) — adding a post to someone else's stack
   * makes no sense. */
  onAddAnother?: () => void;
  /** Renders a delete button at the bottom of the viewer for the
   * CURRENTLY SHOWN post, same "only while it's actually your stack"
   * gating as onAddAnother. */
  onDeletePost?: (postId: string) => void;
  /** Unlike onAddAnother/onDeletePost, passed for BOTH your own stack and
   * everyone else's — the backend allows reacting to your own post, same
   * as a gist's own reactions already do. Tapping the heart calls this
   * with the CURRENTLY SHOWN post's id to toggle the viewer's own
   * reaction. */
  onReact?: (postId: string) => void;
}) {
  const [personIndex, setPersonIndex] = useState(initialIndex);
  // Which way the fall/rise card transition should play — +1 when the NEXT
  // person's stack is coming in (their card enters from the right, the
  // outgoing one exits left), -1 for prev (mirrored). Set in the SAME
  // handler as setPersonIndex so React 18's automatic batching lands both
  // in one render — see goNextPerson/goPrevPerson below. Fed to
  // AnimatePresence's own `custom` prop (not read off component state
  // directly inside variants) specifically so the ALREADY-EXITING card
  // still re-evaluates against a fresh direction value instead of being
  // stuck with whatever `direction` was at ITS OWN mount time — framer-
  // motion's documented fix for exactly this "swipeable carousel" shape.
  const [direction, setDirection] = useState(1);
  // Lazy initializer, not a bare 0 — the openKey block further down (which
  // otherwise does this same lookup) only runs when openKey actually
  // CHANGES after mount; on the very first render lastOpenKey's own
  // useState initializer already captures that same opening openKey value
  // in the same render, so openKey === lastOpenKey from the start and that
  // block never fires at all. Without computing it here too, postIndex
  // would just sit at 0 forever on a fresh mount — personIndex avoids this
  // exact trap by initializing straight from initialIndex below instead of
  // waiting on that block; postIndex needs the same treatment.
  const [postIndex, setPostIndex] = useState(() => {
    const posts0 = people[initialIndex]?.posts ?? [];
    const requestedIdx = initialPostId ? posts0.findIndex((p) => p.id === initialPostId) : -1;
    return requestedIdx !== -1 ? requestedIdx : resumeIndex(posts0, seenPostIds);
  });
  const [introShowing, setIntroShowing] = useState(true);
  const [paused, setPaused] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [commentSheetOpen, setCommentSheetOpen] = useState(false);
  // Only meaningful while the current post is a video — its own real
  // length once the browser reports it, read via onLoadedMetadata below.
  // null until then, so the bar just waits at 0 rather than assuming
  // POST_DURATION_MS and then jarringly restarting once the real duration
  // is known.
  const [videoDurationMs, setVideoDurationMs] = useState<number | null>(null);
  // Whether the CURRENT post's own media has actually finished loading —
  // drives the blurred-thumbnail + spinner overlay below. true for a text
  // post (nothing to load), reset per post by the postKey block further
  // down, flipped by the real <img>/<video> element's own onLoad/
  // onLoadedData once the browser actually has it.
  const [mediaLoaded, setMediaLoaded] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Same shared "is sound on" flag the regular feed's GistMediaGrid videos
  // already use (videoSoundStore.ts) — once someone unmutes ANYWHERE in
  // the app, Hot's videos start unmuted too, no separate first tap needed
  // here. Browsers still force the very first autoplaying video of a
  // session to start muted regardless (see that store's own doc comment);
  // nothing here changes that, the toggle button below is still how
  // anyone gets from muted to unmuted the first time.
  const soundMuted = useVideoSoundStore((s) => s.muted);
  const setSoundMuted = useVideoSoundStore((s) => s.setMuted);

  // Fresh position every time the viewer opens (never resumes wherever a
  // previous open left off) and every time landing on a new person (always
  // starts at their first post, intro replaying) — both derived DURING
  // render by comparing against the last key seen, React's own documented
  // pattern for "reset state when a prop/value changes" without an Effect
  // (see ProfileView's identical lastSyncedUrlTab pattern elsewhere in this
  // app). A real useEffect calling setState synchronously in its body is
  // exactly what React's purity rule flags as a cascading-render risk.
  const openKey = `${open}:${initialIndex}:${initialPostId ?? ""}`;
  const [lastOpenKey, setLastOpenKey] = useState(openKey);
  if (openKey !== lastOpenKey) {
    setLastOpenKey(openKey);
    if (open) {
      setPersonIndex(initialIndex);
      const initialPosts = people[initialIndex]?.posts ?? [];
      // A specific post wins over resumeIndex's own guess when one was
      // actually asked for (see initialPostId's own doc comment) — falls
      // back to resumeIndex if that post isn't found at all (already
      // expired/deleted by the time this was opened), same graceful
      // degrade every other stale-deep-link case in this app already gets.
      const requestedPostIdx = initialPostId ? initialPosts.findIndex((p) => p.id === initialPostId) : -1;
      setPostIndex(requestedPostIdx !== -1 ? requestedPostIdx : resumeIndex(initialPosts, seenPostIds));
      setIntroShowing(true);
      setPaused(false);
    }
  }
  // Resumes at the right post for whoever you land on next, but does NOT
  // replay the intro — that only plays on a fresh tap from the rail (the
  // openKey block above), never while swiping from person to person
  // inside an already-open viewer. Swiping straight into their content
  // (no re-introduction) is what makes a swipe feel like "next," not
  // "open this person again."
  const personKey = open ? `${personIndex}` : null;
  const [lastPersonKey, setLastPersonKey] = useState(personKey);
  if (personKey !== null && personKey !== lastPersonKey) {
    setLastPersonKey(personKey);
    setPostIndex(resumeIndex(people[personIndex]?.posts ?? [], seenPostIds));
  }
  // A fresh post — video or not — starts with no known duration, and with
  // its media treated as not-yet-loaded (even if it's actually already
  // cache-warm from preloadHotMedia — the real <img>/<video> onLoad below
  // flips this back to true almost instantly for anything that WAS
  // preloaded, so there's no visible spinner flash for the common case;
  // this default just covers the genuinely-still-loading case instead of
  // assuming every post is ready). A video's own onLoadedMetadata below
  // fills in the real duration; mediaLoaded is set by onLoad/onLoadedData
  // further down. Same render-time pattern as the two resets above, not an
  // effect, for the same reason. A text post is never "loading" at all —
  // starts true so no spinner ever appears over plain text.
  const postKey = `${personIndex}-${postIndex}`;
  const [lastPostKey, setLastPostKey] = useState(postKey);
  if (postKey !== lastPostKey) {
    setLastPostKey(postKey);
    setVideoDurationMs(null);
    const nextPost = people[personIndex]?.posts[postIndex];
    setMediaLoaded(!nextPost?.mediaKind);
  }

  // Reporting "seen" is a genuine side effect (an external callback, not
  // this component's own state) — a real useEffect is the right place for
  // it, unlike the resets above. Fires for every post landed on, as soon
  // as it's current — not gated on the intro clearing or the bar actually
  // finishing, same as real story apps mark a frame seen the instant it's
  // opened.
  useEffect(() => {
    if (!open) return;
    const p = people[personIndex]?.posts[postIndex];
    if (p) onPostViewed?.(p.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personIndex, postIndex, open]);

  useEffect(() => {
    if (!open || !introShowing) return;
    const t = setTimeout(() => setIntroShowing(false), INTRO_DURATION_MS);
    return () => clearTimeout(t);
  }, [introShowing, open]);

  // No play/pause control anywhere on a video post — the SAME hold-anywhere
  // gesture that pauses a text/photo post's auto-advance bar pauses the
  // video too, since `paused` already drives both. Also holds off playing
  // during the name-reveal intro, same as the bar does.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused || introShowing) v.pause();
    else void v.play();
  }, [paused, introShowing, personIndex, postIndex]);

  const person = people[personIndex];
  const posts = person?.posts ?? [];
  const currentPost = posts[postIndex];
  // Whether whoever's ON SCREEN right now is you — NOT whether onAddAnother/
  // onDeletePost were passed at all, since a mixed own+feed `people` list
  // means the stack currently showing can flip between yours and someone
  // else's mid-session.
  const isMine = !!myAvitag && person?.avitag === myAvitag;

  const goNextPost = () => {
    if (postIndex < posts.length - 1) setPostIndex((i) => i + 1);
    else goNextPerson();
  };
  const goPrevPost = () => {
    if (postIndex > 0) setPostIndex((i) => i - 1);
    else goPrevPerson();
  };
  const goNextPerson = () => {
    if (personIndex < people.length - 1) {
      setDirection(1);
      setPersonIndex((i) => i + 1);
    } else onClose();
  };
  const goPrevPerson = () => {
    if (personIndex > 0) {
      setDirection(-1);
      setPersonIndex((i) => i - 1);
    }
  };

  // Deletes the CURRENTLY SHOWN post, not the whole stack. `posts` is
  // still the pre-delete array here, so its length minus one is what the
  // stack will actually hold once the parent's state update (triggered by
  // onDeletePost, below) lands — used to decide where to land afterward,
  // same tick, so there's no frame where postIndex points past the end of
  // a now-shorter array.
  const handleConfirmDelete = () => {
    if (!currentPost || !onDeletePost) return;
    const remaining = posts.length - 1;
    if (remaining <= 0) {
      onClose();
    } else if (postIndex >= remaining) {
      setPostIndex(remaining - 1);
    }
    onDeletePost(currentPost.id);
    setDeleteConfirmOpen(false);
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldRef = useRef(false);

  const clearHoldTimer = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    startRef.current = { x: e.clientX, y: e.clientY };
    heldRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      heldRef.current = true;
      setPaused(true);
    }, HOLD_THRESHOLD_MS);
  };

  // A swipe/tap that's still travelling hasn't settled into a stationary
  // hold yet — without this, a gesture that simply takes longer than
  // HOLD_THRESHOLD_MS to release (any unhurried tap or swipe) gets the hold
  // timer firing underneath it first, and handlePointerUp's heldRef check
  // then swallows the whole gesture as a pause-and-resume, never reaching
  // the swipe/tap-zone navigation below at all. Cancelling the pending
  // timer the moment real movement shows up keeps "hold" meaning what it's
  // supposed to: the finger stayed put.
  const handlePointerMove = (e: React.PointerEvent) => {
    const start = startRef.current;
    if (!start || !holdTimerRef.current) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > HOLD_CANCEL_MOVE_PX) clearHoldTimer();
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    clearHoldTimer();
    const start = startRef.current;
    startRef.current = null;
    // Releasing a hold just resumes playback — a hold is never itself a
    // navigation gesture.
    if (heldRef.current) {
      heldRef.current = false;
      setPaused(false);
      return;
    }
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) goNextPerson();
      else goPrevPerson();
      return;
    }
    if (introShowing) {
      setIntroShowing(false);
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    const relX = rect ? (e.clientX - rect.left) / rect.width : 0.5;
    if (relX < 0.33) goPrevPost();
    else goNextPost();
  };

  const handlePointerCancel = () => {
    clearHoldTimer();
    if (heldRef.current) {
      heldRef.current = false;
      setPaused(false);
    }
    startRef.current = null;
  };

  if (!person) return null;

  // The poster's own pick when they made one (hot.controller.ts already
  // validated it's a real GIST_CARD_PALETTE hex on the way in) — falling
  // back to a deterministic hash on the post's own id, never a
  // position-based cycle, so the SAME post always renders the SAME color
  // no matter where it lands in the stack.
  const bgColor = currentPost?.colorKey && (GIST_CARD_PALETTE as readonly string[]).includes(currentPost.colorKey)
    ? currentPost.colorKey
    : gistColorFor(currentPost?.id ?? "");
  const barGradient = "linear-gradient(90deg, var(--hot-c), var(--hot-b))";
  const isVideo = currentPost?.mediaKind === "video";
  const isPhoto = currentPost?.mediaKind === "photo";
  // A video's real length once known, else the flat default — and the bar
  // stays paused (see below) until that's actually settled, so it never
  // starts against a guessed duration and has to jump.
  const barDurationMs = isVideo ? (videoDurationMs ?? POST_DURATION_MS) : POST_DURATION_MS;
  // Gated on mediaLoaded too, not just the video-duration check — without
  // this a photo/video's countdown would run (and could auto-advance past
  // it) while the spinner above was still showing, before the viewer ever
  // actually displayed it.
  const barReady = mediaLoaded && (!isVideo || videoDurationMs !== null);

  return (
    <>
    <Modal open={open} onClose={onClose} variant="sheet" desktopCenter className="h-[100dvh] w-full">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        // Belt-and-suspenders against the browser's own native long-press
        // menu on a photo/video (save image, copy, native video controls)
        // — the real fix is pointer-events-none on the media elements
        // themselves below (so a touch never actually lands ON the <img>/
        // <video>, only on this div), but this catches any browser that
        // still fires a context menu via a different path regardless.
        onContextMenu={(e) => e.preventDefault()}
        className="relative h-full w-full select-none overflow-hidden bg-black"
        // bgColor is the TEXT background, and only ever belongs behind
        // TEXT — a photo/video post used to get it too (every branch but
        // video), which meant a palette color flashed behind the media
        // while its own <img>/<video> was still loading. Photo/video now
        // just sit on plain black (bg-black above) until their own
        // content is ready, same as video already did.
        style={{ backgroundColor: isPhoto || isVideo ? undefined : bgColor }}
      >
        {/* Content — the OUTER motion.div is keyed by personIndex only
            (never postIndex), so this transition fires exclusively on a
            person-to-person swipe; tapping through the SAME person's own
            posts just updates the inner div without ever touching this
            boundary, same instant cut as before. Plain framer-motion
            transform here is the safe pattern already proven in this file
            (see the intro's own avatar fix doc comment) — the thing that
            broke earlier was animating an element that ALSO carries its
            own background-image directly; this wrapper has neither, the
            actual <img>/<video> underneath stay static, unanimated
            children same as before.

            Motion itself matches GistStackCard's own mobile mechanic
            exactly (not the desktop peek-stack's diagonal+fade version) —
            a pure horizontal slide with rotation proportional to how far
            off it's traveled, NO opacity fade (stays fully visible the
            whole way), outgoing and incoming animating in parallel like a
            conveyor belt rather than one finishing before the other
            starts. `custom={direction}` on AnimatePresence is framer-
            motion's own documented fix for a direction-aware swipeable
            carousel: without it, the EXITING card's `exit` variant would
            be stuck evaluating against whatever `direction` was at ITS
            OWN mount time, not the fresh value from the swipe that's
            actually removing it — AnimatePresence re-evaluates every
            currently-exiting child's variants against a NEW custom value
            as it changes, which a plain closed-over state read never
            would. EXIT_DISTANCE/MAX_ROTATE/duration are the exact same
            numbers useOverscrollNav.ts's EXIT_DISTANCE_PX/COMMIT_EXIT_S
            and GistStackCard's rotate range use — one consistent "this is
            what a swipe-away feels like" across the app, not a
            second, independently-tuned set. */}
        <AnimatePresence initial={false} custom={direction}>
          <motion.div
            key={personIndex}
            custom={direction}
            className="absolute inset-0"
            variants={personCardVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.5, ease: [0, 0, 0.2, 1] }}
            style={{ willChange: "transform" }}
          >
        {/* Re-keyed per post so nothing carries stale state (a video
            element, scroll position, etc.) from the previous post. */}
        <div key={currentPost?.id} className="absolute inset-0">
          {isPhoto && currentPost?.mediaUrl ? (
            <>
              {/* Blurred, zoomed-in copy of the SAME photo as atmospheric
                  fill — same treatment as the composer's media canvas, so a
                  post never gets cropped (object-contain) regardless of its
                  real aspect ratio, but there's also never a plain
                  letterbox bar. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={currentPost.mediaUrl}
                alt=""
                aria-hidden
                draggable={false}
                // pointer-events-none is the actual fix for the native
                // long-press "save/copy image" menu — a touch that never
                // lands ON the <img> element itself (it passes straight
                // through to the container div, which already owns the
                // hold-to-pause handlers) never triggers the browser's own
                // media-specific gesture handling in the first place.
                // WebkitTouchCallout is the same idea for older iOS Safari
                // specifically, belt-and-suspenders.
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover blur-2xl brightness-[0.55]"
                style={{ WebkitTouchCallout: "none" } as React.CSSProperties}
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={currentPost.mediaUrl}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                style={{ WebkitTouchCallout: "none" } as React.CSSProperties}
                onLoad={() => setMediaLoaded(true)}
                // A failed load (404, offline, bad URL) still clears the
                // spinner and lets the auto-advance timer start — without
                // this, a genuinely broken image spins forever and stalls
                // auto-advance indefinitely (manual tap-to-skip still
                // works regardless, but nothing should hang open-ended).
                onError={() => setMediaLoaded(true)}
              />
            </>
          ) : isVideo && currentPost?.mediaUrl ? (
            // No blurred backdrop for video (decoding the same clip twice
            // just for atmosphere is real battery/CPU cost) — plain black
            // letterboxing instead, same call as the composer's own media
            // canvas. Sound follows the shared videoSoundStore (see the
            // header's own mute toggle below) rather than being hardcoded
            // muted — no play/pause control still (the hold-anywhere
            // gesture above is the only interaction for that). Autoplay
            // driven by the effect above rather than the `autoPlay`
            // attribute, so the exact same instant it becomes current is
            // the instant it's told to play.
            // Advancing is left entirely to the bar's own onAnimationEnd
            // (below) rather than also wiring this element's `onEnded` —
            // its duration is set directly from this video's real length,
            // so the two are already synchronized; listening to both would
            // risk firing goNextPost twice for the same post if they land
            // in the same tick.
            <video
              ref={videoRef}
              src={currentPost.mediaUrl ? mediaVideo(currentPost.mediaUrl) : undefined}
              // A real Cloudinary-rendered frame shows instantly instead of
              // a blank/black rectangle while the clip itself streams in —
              // the same instant win a photo's own blurred backdrop gives.
              poster={currentPost.thumbnailUrl ?? undefined}
              muted={soundMuted}
              playsInline
              disablePictureInPicture
              disableRemotePlayback
              controlsList="nodownload nofullscreen noremoteplayback noplaybackrate"
              // Same pointer-events-none reasoning as the photo's own two
              // <img> tags above — there's no `controls` attribute and no
              // click handler on this element at all (every gesture
              // already goes through the container div's own pointer
              // handlers), so a touch never needs to land ON the video
              // itself, which is what stops the native video context menu/
              // controls overlay from appearing on hold.
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              style={{ WebkitTouchCallout: "none" } as React.CSSProperties}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                setVideoDurationMs(Math.round(el.duration * 1000));
                if (currentPost.mediaUrl && videoHasNoPicture(el)) retryVideo(el, currentPost.mediaUrl, !paused && !introShowing);
              }}
              onLoadedData={() => setMediaLoaded(true)}
              // Same reasoning as the photo's own onError above — a video
              // that fails to load shouldn't spin forever or permanently
              // block auto-advance.
              onError={(e) => {
                const url = currentPost.mediaUrl;
                if (!url || !retryVideo(e.currentTarget, url, !paused && !introShowing)) setMediaLoaded(true);
              }}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-9" style={{ backgroundColor: bgColor }}>
              <p className="text-center font-nunito text-[25px] font-extrabold leading-snug text-white">
                {currentPost?.text}
              </p>
            </div>
          )}

          {/* Loading spinner — over the blurred backdrop for a photo (or
              the poster frame for a video), while the real sharp media is
              still coming in. Never shows for text (mediaLoaded starts
              true for it) and clears the instant onLoad/onLoadedData
              fires above — which, for anything preloadHotMedia already
              warmed in the browser cache (see hotStore.ts), is close to
              immediate, so this is really a fallback for whatever wasn't
              preloaded in time, not the common case. */}
          {(isPhoto || isVideo) && !mediaLoaded && (
            <div className="absolute inset-0 z-[5] flex items-center justify-center">
              <div
                className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/25"
                style={{ borderTopColor: "var(--hot-c)" }}
              />
            </div>
          )}

          {/* Bottom stack — a photo/video's own caption (the same frosted
              panel treatment the composer previews), centered above the
              action row: reactions/views on the left, comment (then
              delete, when present) on the right — same bottom-left/
              bottom-right split the mockup settled on, with the caption
              sitting centered between them instead of off to one side.
              The reaction/comment buttons always render here (every post
              has both, own or someone else's) — delete only for your own
              stack. */}
          {currentPost && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              className="absolute inset-x-3.5 bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] z-10 flex flex-col items-center gap-2"
            >
              {(isPhoto || isVideo) && currentPost.text && (
                // No border (a thin white/20 line reads crisp on a dark
                // photo and muddy/invisible on a bright one — inconsistent
                // by nature, not a one-off styling bug). Depth comes from
                // a stronger blur + a darker fill + a soft drop shadow
                // instead, which stays legible against any photo.
                <div
                  className="pointer-events-none w-full rounded-2xl px-3.5 py-2.5 shadow-lg shadow-black/30 backdrop-blur-xl backdrop-saturate-150"
                  style={{ backgroundColor: "rgba(10,10,14,0.38)" }}
                >
                  <p
                    className="font-nunito text-[13px] font-semibold text-white"
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.25)" }}
                  >
                    {currentPost.text}
                  </p>
                </div>
              )}
              <div className="flex w-full shrink-0 items-center justify-between gap-2">
                {/* Heart + count, same pill treatment as the comment
                    button on the right (bg-black/40, same padding/text
                    size) — passed for own and others' posts alike now, so
                    this is a button in both cases; the plain-span fallback
                    only matters if some future caller omits onReact. */}
                {onReact ? (
                  <button
                    type="button"
                    onClick={() => onReact(currentPost.id)}
                    aria-label={currentPost.myReaction ? "Remove your reaction" : "React to this post"}
                    aria-pressed={currentPost.myReaction}
                    className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/40 px-4 py-2 font-nunito text-[12.5px] font-extrabold text-white backdrop-blur-md transition active:scale-95"
                  >
                    <Heart
                      size={15}
                      fill={currentPost.myReaction ? "currentColor" : "none"}
                      className={currentPost.myReaction ? "text-[var(--hot-c)]" : undefined}
                    />
                    {compactNumber(currentPost.reactionsCount)}
                  </button>
                ) : (
                  <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/40 px-4 py-2 font-nunito text-[12.5px] font-extrabold text-white backdrop-blur-md">
                    <Heart size={15} />
                    {compactNumber(currentPost.reactionsCount)}
                  </span>
                )}

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      // Same "hold pauses everything" state the long-press
                      // gesture already drives — without this, the post
                      // would keep auto-advancing (and a video keep
                      // playing) underneath the sheet while someone's
                      // reading/typing.
                      setPaused(true);
                      setCommentSheetOpen(true);
                    }}
                    aria-label={currentPost.commentsCount > 0 ? `View ${currentPost.commentsCount} comments` : "Comment"}
                    className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/40 px-4 py-2 font-nunito text-[12.5px] font-extrabold text-white backdrop-blur-md active:scale-95"
                  >
                    <CommentIconFill size={15} weight="fill" />
                    {compactNumber(currentPost.commentsCount)}
                  </button>
                  {onDeletePost && isMine && (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmOpen(true)}
                      className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/40 px-4 py-2 font-nunito text-[12.5px] font-extrabold text-white backdrop-blur-md active:scale-95"
                    >
                      <DeleteIconFill size={15} weight="fill" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
          </motion.div>
        </AnimatePresence>

        {/* Segmented bars — one per post, same yellow→orange burn gradient
            the rail's own rings use. Only the CURRENTLY ACTIVE segment is
            ever colored/animated; every other one sits empty — including
            posts already passed this session, since a post gets marked
            seen the instant it becomes current (see the effect above), so
            "already seen" and "not currently showing" are the same set.
            That's also what makes a returning viewer's bars immediately
            show which posts are old news (empty) vs. genuinely new,
            instead of the whole row lighting up as a plain progress
            trail. */}
        <div className="absolute left-3 right-3 top-[calc(0.85rem+env(safe-area-inset-top,0px))] z-10 flex gap-1">
          {posts.map((p, i) => (
            <div key={p.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
              {i === postIndex && (
                <div
                  key={`${personIndex}-${postIndex}-${barDurationMs}`}
                  className="h-full"
                  style={{
                    backgroundImage: barGradient,
                    animation: `hot-viewer-bar-fill ${barDurationMs}ms linear forwards`,
                    animationPlayState: barReady && !introShowing && !paused ? "running" : "paused",
                  }}
                  onAnimationEnd={goNextPost}
                />
              )}
            </div>
          ))}
        </div>

        {/* Header — its own pointer handlers stop propagation so tapping
            the avatar/name/close never also triggers the tap-to-advance
            zone underneath it. */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          className="absolute left-3 right-3 top-[calc(1.6rem+env(safe-area-inset-top,0px))] z-10 flex items-center gap-2"
        >
          {/* Avatar + name/handle link out to the real profile page — same
              `/{avitag}` route GistCard's own poster links use. The inner
              Link uses `contents` display so it slots its two spans
              straight into the surrounding flex-col with no layout change
              of its own; tags stay OUTSIDE any link (tapping a campus/
              major pill isn't "visit this person," it's just context).
              Neither Link needs its own stopPropagation beyond what the
              header row above already does for the tap-to-advance zone
              underneath. */}
          <Link href={`/${person.avitag}`} onClick={onClose} className="shrink-0">
            <div
              className="h-[34px] w-[34px] rounded-full bg-cover bg-center ring-[1.5px] ring-white/60"
              style={{ backgroundImage: person.avatarGradient }}
            />
          </Link>
          <div className="flex min-w-0 flex-col gap-0.5 leading-tight">
            <Link href={`/${person.avitag}`} onClick={onClose} className="contents">
              <span className="truncate font-nunito text-[13px] font-extrabold text-white">{person.firstName}</span>
              <span className="truncate font-nunito text-[10.5px] font-semibold text-white/65">
                @{person.avitag}
              </span>
            </Link>
            {(person.campusTag || person.majorTag || person.level) && (
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                {person.campusTag && (
                  <span className="rounded-full bg-white/15 px-1.5 py-[1px] font-nunito text-[8px] font-bold uppercase tracking-wide text-white/90">
                    {person.campusTag}
                  </span>
                )}
                {person.majorTag && (
                  <span className="rounded-full bg-white/15 px-1.5 py-[1px] font-nunito text-[7.5px] font-semibold uppercase tracking-wide text-white/75">
                    {person.majorTag}
                  </span>
                )}
                {person.level && (
                  <span className="rounded-full bg-white/15 px-1.5 py-[1px] font-nunito text-[7px] font-medium uppercase tracking-wide text-white/60">
                    {person.level}
                  </span>
                )}
              </div>
            )}
          </div>
          <span className="ml-auto shrink-0 font-nunito text-[10.5px] font-semibold text-white/55">
            {currentPost ? timeAgoLabel(currentPost.createdAt, now) : ""}
          </span>
          {isVideo && (
            <button
              type="button"
              onClick={() => setSoundMuted(!soundMuted)}
              aria-label={soundMuted ? "Unmute" : "Mute"}
              className="ml-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/25 text-white"
            >
              {soundMuted ? (
                <MuteIconFill className="h-4 w-4" weight="fill" />
              ) : (
                <VolumeIconFill className="h-4 w-4" weight="fill" />
              )}
            </button>
          )}
          {onAddAnother && isMine && (
            <button
              type="button"
              onClick={onAddAnother}
              aria-label="Add another post"
              className="ml-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/25 text-white"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ml-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/25 text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Rank pill — fire gradient, same as the intro's own 🔥 badge
            below, only when this post is genuinely in today's top
            RANK_PILL_MAX. Its own row with real breathing room under the
            header (top-[6.1rem]ish, not hugging the avatar row right
            above it) — the reactions/views capsule used to share this row
            but now lives in the bottom stack instead, left of the
            caption, mirroring the comment button's own spot on the right.
            Own stopPropagation guard, same reasoning the header row above
            already gives. */}
        {currentPost && currentPost.rank != null && currentPost.rank <= RANK_PILL_MAX && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            className="absolute left-3 top-[calc(6.1rem+env(safe-area-inset-top,0px))] z-10"
          >
            <span
              className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 font-nunito text-[11px] font-extrabold text-white shadow-sm shadow-black/20"
              style={{ backgroundImage: "linear-gradient(90deg, var(--hot-a), var(--hot-b))" }}
            >
              <FlameIconFill size={13} weight="fill" />
              Top {currentPost.rank} today
            </span>
          </div>
        )}

        {/* Name Reveal Intro — plays once per person landed on, then
            clears itself (or a tap skips it early, same as the pause
            check above). Plain CSS keyframes, not framer-motion — see
            globals.css's own doc comment on .hot-intro-overlay for why.
            Each piece gets its own animation-delay (avatar lands first,
            then name/handle, then the info pills) so landing on someone
            new feels like a lit match catching, not everything popping in
            at once — same fire-burst language as the rail's own "As e
            dey hot" eyebrow (hot-eyebrow-ember), reused here rather than
            invented fresh. No exit animation (this is a plain conditional
            render, not AnimatePresence) — it simply clears once
            introShowing flips, same as before this pass. */}
        {introShowing && (
          <div
            aria-hidden={!introShowing}
            className="hot-intro-overlay absolute inset-0 z-20 flex flex-col items-center justify-center gap-3.5"
            style={{ backgroundImage: "linear-gradient(160deg, #2a1206, #0b0704)" }}
          >
            <div className="hot-intro-avatar relative h-[88px] w-[88px]">
              {/* The actual photo lives on its own unanimated child, never
                  the div that carries the bounce-in animation — an element
                  that's both animating its own `transform` AND painting a
                  `background-image` was observed live failing to paint
                  that image at all (confirmed two ways: identical failure
                  with framer-motion's transform animation and with this
                  plain CSS one), while a transform-animated ANCESTOR with
                  a static, un-animated image child paints every frame
                  correctly — the image still visually scales/rotates with
                  its parent either way. */}
              <div className="absolute inset-0 rounded-full bg-cover bg-center" style={{ backgroundImage: person.avatarGradient }} />
              <div
                className="hot-ring-live absolute -inset-1.5 -z-10 rounded-full"
                style={
                  {
                    backgroundImage: "conic-gradient(var(--hot-c), var(--hot-b), var(--hot-a), var(--hot-c))",
                    "--hot-spin-dur": "5s",
                    "--hot-flicker-sat": 1.3,
                    "--hot-flicker-bright": 1.15,
                  } as React.CSSProperties
                }
              />
              {INTRO_EMBERS.map((left, i) => (
                <span
                  key={i}
                  className="hot-eyebrow-ember"
                  style={{ left: `calc(50% + ${left}px)`, bottom: 0, animationDelay: `${140 + i * 40}ms` }}
                />
              ))}
            </div>
            <div className="hot-intro-name flex flex-col items-center gap-0.5">
              <span className="font-nunito text-[19px] font-extrabold text-white">{person.firstName}</span>
              <span className="font-nunito text-[12px] font-semibold text-white/55">@{person.avitag}</span>
            </div>
            {(person.campusTag || person.majorTag || person.level) && (
              <div className="hot-intro-tags flex flex-wrap items-center justify-center gap-1.5 px-10">
                {person.campusTag && (
                  <span className="rounded-full bg-white/15 px-2.5 py-1 font-nunito text-[10px] font-bold uppercase tracking-wide text-white/90">
                    {person.campusTag}
                  </span>
                )}
                {person.majorTag && (
                  <span className="rounded-full bg-white/15 px-2.5 py-1 font-nunito text-[9.5px] font-semibold uppercase tracking-wide text-white/75">
                    {person.majorTag}
                  </span>
                )}
                {person.level && (
                  <span className="rounded-full bg-white/15 px-2.5 py-1 font-nunito text-[9px] font-medium uppercase tracking-wide text-white/60">
                    {person.level}
                  </span>
                )}
              </div>
            )}
            {person.bio && (
              <p className="hot-intro-bio max-w-[280px] text-center font-nunito text-[12px] font-semibold leading-snug text-white/70">
                {person.bio}
              </p>
            )}
            <div className="hot-intro-badges flex items-center gap-1.5">
              <span className="flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1.5 font-nunito text-[11px] font-extrabold text-[var(--hot-c)]">
                🔥 posted {currentPost ? timeAgoLabel(currentPost.createdAt, now) : ""} ago
              </span>
              {/* The ephemeral premise made concrete, not just implied —
                  how much longer this specific post has, plus how many
                  are in the stack when there's more than one, so the
                  pause actually orients you for what you're about to
                  watch instead of only naming who. */}
              <span className="flex items-center gap-1 rounded-full bg-black/30 px-3 py-1.5 font-nunito text-[11px] font-extrabold text-white/70">
                ⏳ {currentPost ? expiryLabel(currentPost.createdAt, now) : ""} left
                {posts.length > 1 && ` · ${posts.length} posts`}
              </span>
            </div>
          </div>
        )}
      </div>
    </Modal>
    {onDeletePost && isMine && (
      <ConfirmModal
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Delete this post?"
        message="This can't be undone — it's gone for everyone right away, not just when the 24h runs out."
        confirmLabel="Delete"
        icon={<DeleteIconFill size={26} weight="fill" />}
      />
    )}
    <HotCommentSheet
      open={commentSheetOpen}
      onClose={() => {
        setCommentSheetOpen(false);
        setPaused(false);
      }}
      hotPostId={currentPost?.id ?? null}
      commentCount={currentPost?.commentsCount ?? 0}
    />
    </>
  );
}
