"use client";

/**
 * The real "As e dey hot" fire ring — split out of EDeyHotRail.tsx so any
 * other rail of hot posts (the profile page's BirthdayWishesRail included)
 * gets the EXACT same visual treatment: per-post burn-down arcs, seen/
 * unseen dimming, the rotate+flicker "living flame" animation — instead of
 * a simplified one-off reimplementation drifting out of sync with the main
 * feed's rail over time.
 */

import type React from "react";

const HOURS = 60 * 60 * 1000;
const DAY = 24 * HOURS;

// No real avatar photo on file — same fallback treatment "You" already got
// before there was any real data to show, now used for anyone else in the
// feed without a profile photo too.
export const FALLBACK_AVATAR_GRADIENT = "linear-gradient(135deg, var(--brand-light), var(--brand))";

export function avatarGradientFor(imageUrl: string | null): string {
  return imageUrl ? `url("${imageUrl}")` : FALLBACK_AVATAR_GRADIENT;
}

export function formatRemaining(ms: number): string {
  if (ms <= 0) return "gone";
  const h = Math.floor(ms / HOURS);
  const m = Math.floor((ms % HOURS) / (60 * 1000));
  if (h >= 1) return `${h}h`;
  return `${Math.max(1, m)}m`;
}

function clampFraction(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/** The minimum a post needs to drive its own ring/segment — a plain
 * {id, expiresAt} pair, not the full HotPost shape — so a caller with a
 * narrower data source (like the Wishes rail's WishPost) never has to
 * fabricate fake text/media/reaction fields just to satisfy this type. */
export interface RingPost {
  id: string;
  expiresAt: number;
}

// A single post's own flame sweep, confined to one arc [start,end) instead
// of the full circle — the same shape a lone post's ring always used, just
// parameterized so it can also be one slice of a multi-post ring. Hard
// stops (repeating the same angle twice) are what give each segment a
// crisp edge instead of blending into its neighbor. Mostly Kampos's own
// brand yellow (--hot-c), not the generic "fire is red" default — red
// (--hot-a) only shows up as a small sliver right at the tail (~90%
// yellow, ~10% red), no orange in between. A SEEN post's own arc is just
// flat grey, same treatment as a fully-seen ring — per-post, not
// all-or-nothing for the whole person.
function segmentStops(post: RingPost, now: number, seen: boolean, startDeg: number, endDeg: number): string {
  if (seen) return `var(--color-line) ${startDeg}deg, var(--color-line) ${endDeg}deg`;
  const width = endDeg - startDeg;
  const clamped = clampFraction((post.expiresAt - now) / DAY);
  const flameLen = clamped * width;
  return [
    `var(--hot-c) ${startDeg}deg`,
    `var(--hot-c) ${startDeg + flameLen * 0.85}deg`,
    `var(--hot-a) ${startDeg + flameLen}deg`,
    `var(--color-line) ${startDeg + flameLen}deg`,
    `var(--color-line) ${endDeg}deg`,
  ].join(", ");
}

export const MAX_SEGMENTS = 6;

// Posts must already be sorted soonest-expiring first. One post: the
// ring's original full-circle sweep, unchanged. Multiple posts: the ring
// splits into one arc per post (up to MAX_SEGMENTS, soonest — i.e. most
// urgent — first) with small gaps between them, each burning down on its
// OWN post's clock rather than one shared arc for the whole person.
export function buildRingGradient(posts: RingPost[], now: number, seenPostIds: Set<string>): string {
  if (posts.length === 0) return "var(--color-line)";
  if (posts.length === 1) return `conic-gradient(from -90deg, ${segmentStops(posts[0], now, seenPostIds.has(posts[0].id), 0, 360)})`;

  const visible = posts.slice(0, MAX_SEGMENTS);
  const n = visible.length;
  const gapDeg = Math.max(4, 10 - n);
  const segWidth = (360 - gapDeg * n) / n;
  const stops: string[] = [];
  let cursor = 0;
  visible.forEach((post, i) => {
    const start = cursor;
    const end = start + segWidth;
    stops.push(segmentStops(post, now, seenPostIds.has(post.id), start, end));
    cursor = end;
    if (i < n - 1) {
      stops.push(`transparent ${cursor}deg`, `transparent ${cursor + gapDeg}deg`);
      cursor += gapDeg;
    }
  });
  return `conic-gradient(from -90deg, ${stops.join(", ")})`;
}

/** One ring — for a single post, a full-circle flame arc; for multiple, a
 * segmented ring (one independently burning-down arc per post, capped at
 * MAX_SEGMENTS with a "+N" badge for the rest — see buildRingGradient).
 * Either way it sits under a rotate+flicker animation so it reads as a
 * living flame rather than a static badge, driven by the SOONEST post's
 * own remaining time: fresh spins fast and flickers bright, near-expiry
 * is almost still and duller — an ember cooling, not getting MORE
 * agitated as it dies. Seen rings drop the color, the segments, and the
 * animation entirely — stillness itself is the "already looked" signal,
 * same as a dimmed IG ring. */
export function HotRing({
  gradient,
  avatarNode,
  posts,
  now,
  seen,
  seenPostIds,
  size = 46,
}: {
  gradient?: string;
  avatarNode?: React.ReactNode;
  posts: RingPost[];
  now: number;
  /** ALL of this person's posts are seen — the ring goes fully static/grey,
   * dropping the animation entirely. A partially-seen ring (some but not
   * all posts in `seenPostIds`) still animates; only the individually-seen
   * segments within it render grey via buildRingGradient. */
  seen: boolean;
  seenPostIds: Set<string>;
  /** Ring diameter in px — defaults to the main feed's 46px; the Wishes
   * rail renders a touch smaller (52px slot incl. padding) to fit more
   * wishers per row, same way the main rail already scales for its own
   * skeleton vs. live state. */
  size?: number;
}) {
  const soonest = posts[0];
  const clamped = soonest ? clampFraction((soonest.expiresAt - now) / DAY) : 0;
  // Always a `backgroundImage` value, never the `background` shorthand —
  // this used to toggle between the two depending on `seen`, which is
  // exactly the pattern React warns breaks ("conflicting property... can
  // lead to styling bugs") since it means the SAME style key flips identity
  // across rerenders. A flat color wrapped as a solid-color gradient is
  // still a valid `backgroundImage`, so seen never needs `background` at
  // all.
  const ringBackground = seen
    ? "linear-gradient(var(--color-line), var(--color-line))"
    : buildRingGradient(posts, now, seenPostIds);
  const overflow = Math.max(0, posts.length - MAX_SEGMENTS);

  // Fresh (clamped=1): 4s per spin, full flicker brightness. Near-expiry
  // (clamped=0): 48s per spin — visually almost frozen — and a much
  // duller flicker range, like the fire is running out of fuel.
  const spinDuration = 4 + (1 - clamped) * 44;
  const flickerPeakSat = 1.05 + clamped * 0.3;
  const flickerPeakBright = 1.03 + clamped * 0.16;

  return (
    <div className="relative shrink-0" style={{ height: size, width: size }}>
      <div
        className={`absolute inset-0 rounded-full ${!seen ? "hot-ring-live" : ""}`}
        style={{
          backgroundImage: ringBackground,
          ...(seen
            ? {}
            : ({
                "--hot-spin-dur": `${spinDuration}s`,
                "--hot-flicker-sat": flickerPeakSat,
                "--hot-flicker-bright": flickerPeakBright,
              } as React.CSSProperties)),
        }}
      />
      <div className="absolute inset-[2px] rounded-full bg-surface p-[2px]">
        {avatarNode ?? (
          <div className="h-full w-full rounded-full bg-cover bg-center" style={{ backgroundImage: gradient }} />
        )}
      </div>
      {overflow > 0 && (
        <span className="absolute -bottom-1 -left-1 flex h-[13px] min-w-[13px] items-center justify-center rounded-full border border-surface bg-brand-ink px-[3px] font-nunito text-[6.5px] font-extrabold text-white">
          +{overflow}
        </span>
      )}
    </div>
  );
}
