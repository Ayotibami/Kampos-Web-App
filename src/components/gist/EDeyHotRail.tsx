"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { Plus } from "@/components/ui/icons";
import { useAuthStore } from "@/stores/authStore";
import { useHotStore, type HotPerson } from "@/stores/hotStore";
import { avatarGradientFor, formatRemaining, HotRing } from "./HotRing";
import { EDeyHotComposer } from "./EDeyHotComposer";
import { HotExplainerModal, hotExplainerDismissed, dismissHotExplainerForever } from "./HotExplainerModal";

const HOURS = 60 * 60 * 1000;
const DAY = 24 * HOURS;

/** Loading state — eight grey circles (matching the app's own bg-line/60
 * skeleton convention, see FeedGistCardSkeleton) but with the same real
 * fire ring shimmering around each one (.hot-ring-live, the exact
 * rotating/flickering conic-gradient every real HotRing uses) — so even
 * the "nothing's loaded yet" state still reads as fire, not a generic
 * grey pulse. Shown only until the very first fetch resolves (loaded),
 * never again after — a refetch later just swaps rings in place. */
function HotRailSkeleton() {
  return (
    <div className="flex w-full gap-3.5 overflow-x-auto px-4 pb-1 pt-2.5 no-scrollbar sm:px-6">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex shrink-0 flex-col items-center gap-1">
          <div className="relative h-[46px] w-[46px] shrink-0">
            <div
              className="hot-ring-live absolute inset-0 rounded-full"
              style={
                {
                  backgroundImage: "conic-gradient(var(--hot-c), var(--hot-b), var(--hot-a), var(--hot-b), var(--hot-c))",
                  "--hot-spin-dur": "3s",
                  "--hot-flicker-sat": 1.2,
                  "--hot-flicker-bright": 1.15,
                } as React.CSSProperties
              }
            />
            <div className="absolute inset-[2px] rounded-full bg-line/60" />
          </div>
          <div className="h-[9px] w-9 rounded-full bg-line/50" />
        </div>
      ))}
    </div>
  );
}

export function EDeyHotRail() {
  const router = useRouter();
  const myAvitag = useAuthStore((s) => s.avitag);
  const myImageUrl = useAuthStore(
    (s) => (s.profiles.find((p) => p.avitag === s.avitag)?.image_url as string | undefined) ?? null,
  );

  const myPosts = useHotStore((s) => s.myPosts);
  const feed = useHotStore((s) => s.feed);
  const loaded = useHotStore((s) => s.loaded);
  const fetchAll = useHotStore((s) => s.fetchAll);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  // `seenPostIds` derived straight from each post's own `.seen` flag
  // (already correct per-viewer, from the backend's own hot_post_seen
  // join) rather than tracked as separate local state — HotRing/
  // buildRingGradient/EDeyHotViewer all still take a plain Set<string>,
  // same prop shape they always have, just fed from real data now instead
  // of mock state.
  const seenPostIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of myPosts) if (p.seen) ids.add(p.id);
    for (const person of feed) for (const p of person.posts) if (p.seen) ids.add(p.id);
    return ids;
  }, [myPosts, feed]);

  // `now` lives in state rather than a plain `Date.now()` call in the render
  // body — the latter is an impure call during render (React's own purity
  // rule flags it). Updated once a minute so every ring's burn-down arc
  // visibly shrinks over real time, not just on next navigation.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const [composerOpen, setComposerOpen] = useState(false);
  const [explainerOpen, setExplainerOpen] = useState(false);
  // Every path that opens the composer goes through this one gate — the
  // explainer shows once (first-ever tap, per this browser's own
  // localStorage flag), then every SUBSEQUENT compose attempt skips
  // straight to the composer, same as hotExplainerDismissed() already
  // deciding not to show it again. Either explainer button ("Got it" or
  // "Don't show me again") still opens the composer right after — this is
  // a one-time heads up, not a gate that blocks posting.
  const openComposer = () => {
    if (hotExplainerDismissed()) setComposerOpen(true);
    else setExplainerOpen(true);
  };

  // A post past its own 24h line is pruned from what's actually rendered,
  // not just left to show a "gone"/zero state — the backend already
  // refuses to return an expired post on a fresh fetch (every read-side
  // query filters `created_at > NOW() - 24h`), so the client re-ticking
  // past that same line should make it vanish here too, rather than
  // waiting on the next fetchAll() (which only fires on mount or a WS
  // push, not continuously) to catch up. A person whose every post just
  // expired drops out of the rail entirely, same as if the backend had
  // never sent them this time around.
  const rings = useMemo(
    () =>
      feed
        .map((person: HotPerson) => {
          // Soonest-expiring first — buildRingGradient/HotRing both assume
          // this order (segment 0 = most urgent post, drives the ring's
          // overall spin speed). The backend already returns each person's
          // posts oldest-first (soonest to expire), so this sort is a no-op
          // in practice — kept explicit so this component's own correctness
          // never silently depends on the API happening to agree.
          const sortedPosts = person.posts.filter((p) => p.expiresAt > now).sort((a, b) => a.expiresAt - b.expiresAt);
          return {
            person,
            sortedPosts,
            remainingMs: sortedPosts.length > 0 ? sortedPosts[0].expiresAt - now : 0,
            seen: sortedPosts.length > 0 && sortedPosts.every((p) => seenPostIds.has(p.id)),
          };
        })
        .filter((r) => r.sortedPosts.length > 0),
    [feed, seenPostIds, now],
  );

  // Same pruning for your own stack — once every post you've put up has
  // aged out, the avatar falls back to the dashed "add yours" state
  // instead of showing a ring with nothing live left in it.
  const visibleMyPosts = useMemo(() => myPosts.filter((p) => p.expiresAt > now), [myPosts, now]);

  // The "As e dey hot" chip is an explainer, not permanent chrome — it only
  // needs to register once per visit, then get out of the rings' way.
  const [labelPhase, setLabelPhase] = useState<"typing" | "burning" | "gone">("typing");
  useEffect(() => {
    const burnTimer = setTimeout(() => setLabelPhase("burning"), 5000);
    const goneTimer = setTimeout(() => setLabelPhase("gone"), 5000 + 1300);
    return () => {
      clearTimeout(burnTimer);
      clearTimeout(goneTimer);
    };
  }, []);

  return (
    <div className="pb-2.5">
      {/* Deliberately NOT wrapped in the same mx-auto max-w-[740px] column the
          wordmark row uses — that column is what made this feel boxed-in and
          only fit 4-5 rings before the padding cut it off. The scroll track
          itself spans the full panel width (edge to edge on mobile, and on
          desktop too since AppShell's "feed" variant is already
          md:max-w-none) with just a small edge inset. */}
      {/* pt-2.5: `overflow-x-auto` implicitly makes the y-axis "auto" too
          (the CSS spec ties the two together — you can't scroll one axis
          without the other becoming at least clipping), so the urgent
          badge's `-top-1` offset (see below) was getting sliced off by the
          container's own top edge with nothing above it to clip into. */}
      {/* The section label — its OWN row above the scrollable rings, never
          inside it, so it can't be mistaken for a post/person the way the
          old in-row ring badge could. A dramatic ring of fire genuinely
          circles the pill (a rotating conic-gradient clipped to a thin
          border, same trick real "animated gradient border" UIs use, plus
          a softer blurred copy behind it for glow) — not the flat static
          badge this used to be. Shown once per page load, then burns away
          in one real animated beat 5s later (flare bright, embers burst
          outward, THEN the whole row's height collapses via max-height so
          the rings actually shift up and reclaim the space, not just fade
          in place). */}
      {labelPhase !== "gone" && (
        <div
          // overflow-x-auto rather than plain overflow-hidden — the added
          // "disappears after 24 hours" text can run wider than the
          // narrowest phones, and this scrolls it instead of clipping it,
          // while overflow-y-hidden (needed for the max-height collapse
          // below) still applies on its own axis.
          className={`overflow-y-hidden overflow-x-auto px-4 no-scrollbar sm:px-6 ${
            labelPhase === "burning" ? "hot-eyebrow-collapse" : ""
          }`}
          style={{ maxHeight: 40 }}
        >
          <div className={`relative inline-flex ${labelPhase === "burning" ? "hot-eyebrow-flare" : "hot-eyebrow-enter"}`}>
            {/* soft blurred glow, larger and looser than the crisp ring below */}
            <div
              className="hot-ring-live absolute -inset-2 rounded-full blur-md"
              style={
                {
                  backgroundImage: "conic-gradient(var(--hot-c), var(--hot-b), var(--hot-a), var(--hot-b), var(--hot-c))",
                  opacity: 0.55,
                  "--hot-spin-dur": "2.6s",
                  "--hot-flicker-sat": 1.3,
                  "--hot-flicker-bright": 1.2,
                } as React.CSSProperties
              }
            />
            {/* the crisp ring itself — an oversized rotating conic-gradient,
                clipped down to a thin border by this wrapper's padding +
                overflow-hidden, so it reads as a real moving flame outline
                around the pill regardless of the pill's (non-circular)
                shape. */}
            <div className="relative overflow-hidden rounded-full p-[2px]">
              <div
                className="hot-ring-live absolute -inset-[60%] rounded-full"
                style={
                  {
                    backgroundImage: "conic-gradient(var(--hot-c), var(--hot-b), var(--hot-a), var(--hot-b), var(--hot-c))",
                    "--hot-spin-dur": "2.6s",
                    "--hot-flicker-sat": 1.3,
                    "--hot-flicker-bright": 1.2,
                  } as React.CSSProperties
                }
              />
              <div className="relative flex items-center gap-1.5 whitespace-nowrap rounded-full bg-surface px-3.5 py-1.5">
                {/* Three layered flame shapes, each flickering on its own
                    independent timing (outer/mid/core) — a real licking
                    flame instead of a static icon glyph. Same trick as a
                    hand-lit match's flame, just sized down to sit inline
                    with the text. */}
                <div className="relative h-4 w-3 shrink-0" style={{ filter: "drop-shadow(0 0 3px rgba(255,193,7,.5))" }}>
                  <span
                    className="hot-flame-lick-outer absolute bottom-0 left-1/2 -translate-x-1/2 rounded-[50%/62%_62%_38%_38%]"
                    style={{ width: "12px", height: "16px", backgroundImage: "linear-gradient(180deg, var(--hot-a), var(--hot-b) 60%, var(--hot-c))" }}
                  />
                  <span
                    className="hot-flame-lick-mid absolute bottom-0 left-1/2 -translate-x-1/2 rounded-[50%/62%_62%_38%_38%]"
                    style={{ width: "8px", height: "11px", backgroundImage: "linear-gradient(180deg, var(--hot-b), var(--hot-c))" }}
                  />
                  <span
                    className="hot-flame-lick-core absolute bottom-0 left-1/2 -translate-x-1/2 rounded-[50%/62%_62%_38%_38%]"
                    style={{ width: "4px", height: "6px", backgroundImage: "linear-gradient(180deg, var(--hot-c), #fff6d6)" }}
                  />
                </div>
                <span className="font-nunito text-[12.5px] font-extrabold text-ink">As e dey hot</span>
                <span className="font-nunito text-[10.5px] font-semibold text-faint">· disappears after 24 hours</span>
              </div>
            </div>
            {labelPhase === "burning" &&
              [-10, 10, 28, 46, 64, 82].map((left, i) => (
                <span
                  key={i}
                  className="hot-eyebrow-ember"
                  style={{ left: `${left}%`, animationDelay: `${i * 45}ms` }}
                />
              ))}
          </div>
        </div>
      )}

      {!loaded ? (
        <HotRailSkeleton />
      ) : (
      <div className="flex w-full gap-3.5 overflow-x-auto px-4 pb-1 pt-2.5 no-scrollbar sm:px-6">

        {/* Two separate tap targets now, not one button doing both jobs —
            the avatar/ring opens the VIEWER (your own stack), the "+"
            badge opens the COMPOSER. With nothing posted yet there's
            nothing to view, so the avatar falls back to the composer too;
            once you've posted, tapping the avatar and tapping "+" go to
            two genuinely different places. */}
        <div className="flex shrink-0 flex-col items-center gap-1">
          <div className="relative">
            <button
              type="button"
              onClick={() => (visibleMyPosts.length > 0 ? router.push(`/hot?avitag=${encodeURIComponent(myAvitag ?? "")}`) : openComposer())}
              aria-label={visibleMyPosts.length > 0 ? "View your Hot stories" : "Post something hot"}
              className="block active:scale-95"
            >
              {visibleMyPosts.length > 0 ? (
                <HotRing
                  posts={[...visibleMyPosts].sort((a, b) => a.expiresAt - b.expiresAt)}
                  now={now}
                  seen={visibleMyPosts.every((p) => seenPostIds.has(p.id))}
                  seenPostIds={seenPostIds}
                  avatarNode={
                    <div className="h-full w-full overflow-hidden rounded-full">
                      <Avatar src={myImageUrl} />
                    </div>
                  }
                />
              ) : (
                <div className="flex h-[46px] w-[46px] items-center justify-center rounded-full border-2 border-dashed border-faint/70">
                  <div className="h-[38px] w-[38px] overflow-hidden rounded-full ring-1 ring-line">
                    <Avatar src={myImageUrl} />
                  </div>
                </div>
              )}
            </button>
            <button
              type="button"
              onClick={openComposer}
              aria-label="Post something hot"
              className="absolute -bottom-0.5 -right-0.5 flex h-[16px] w-[16px] items-center justify-center rounded-full border-2 border-surface text-white active:scale-90"
              style={{ backgroundColor: "var(--hot-c)" }}
            >
              <Plus className="h-2 w-2" strokeWidth={3} />
            </button>
          </div>
          <span className="max-w-[50px] truncate font-nunito text-[9.5px] font-semibold text-muted">
            {visibleMyPosts.length > 0 ? "You" : "Add yours"}
          </span>
        </div>

        {rings.map(({ person, sortedPosts, remainingMs, seen }) => (
          <button
            key={person.avitag}
            type="button"
            onClick={() => router.push(`/hot?avitag=${encodeURIComponent(person.avitag)}`)}
            className="flex shrink-0 flex-col items-center gap-1 active:scale-95"
          >
            <div className="relative">
              <HotRing
                gradient={avatarGradientFor(person.imageUrl)}
                posts={sortedPosts}
                now={now}
                seen={seen}
                seenPostIds={seenPostIds}
              />
              {!seen && remainingMs < 2 * HOURS && (
                // Bright fire-yellow (--hot-c) rather than the usual danger
                // red.
                <span
                  className="absolute -top-1 right-0 rounded-full px-1 py-[1px] font-nunito text-[7px] font-extrabold text-white shadow-sm"
                  style={{ backgroundColor: "var(--hot-c)", boxShadow: "0 1px 4px rgba(255, 193, 7, 0.5)" }}
                >
                  {formatRemaining(remainingMs)}
                </span>
              )}
            </div>
            <span className="max-w-[50px] truncate font-nunito text-[9.5px] font-semibold text-ink">
              {person.avitag}
            </span>
          </button>
        ))}
      </div>
      )}

      <EDeyHotComposer open={composerOpen} onClose={() => setComposerOpen(false)} />

      <HotExplainerModal
        open={explainerOpen}
        onClose={() => {
          setExplainerOpen(false);
          setComposerOpen(true);
        }}
        onDontShowAgain={() => {
          dismissHotExplainerForever();
          setExplainerOpen(false);
          setComposerOpen(true);
        }}
      />
    </div>
  );
}
