"use client";

/**
 * "Wishes" — a horizontal row of everyone who's wished this profile's
 * owner a happy birthday via a Hot post, shown on the profile page itself
 * (below the bio card — see ProfileView.tsx's own placement) so it reads
 * as social proof of the celebration, not another notification. Public to
 * ANYONE visiting the profile, same as the celebration UI itself (crown/
 * confetti/cake) — not gated to the owner or their circle, and
 * deliberately not scoped by campus either (see hot.repo.ts's
 * listLiveWishesFor doc comment): a wish from anywhere should still show.
 *
 * Reuses the EXACT same HotRing component (and the per-wisher grouping,
 * seen-dimming, burn-down segments) the main feed's EDeyHotRail uses —
 * see HotRing.tsx's own doc comment — so a wisher with 2+ live posts gets
 * a real segmented, independently-burning ring, not a flat static badge.
 * The only thing genuinely simplified here is the viewer identity used
 * for `seen`: a logged-out guest always gets seen:false from the backend
 * (nothing to dim for someone with no seen-history), which is correct,
 * not a corner cut.
 *
 * Tapping a ring deep-links to that wisher's Hot stack
 * (`/hot?avitag=X`) — same destination tapping any OTHER person's ring
 * in the main feed goes to, so a wisher with several wish posts opens
 * into their full stack rather than jumping to just one of them.
 */

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchWishesFor, type WishPerson } from "@/stores/hotStore";
import { avatarGradientFor, formatRemaining, HotRing } from "@/components/gist/HotRing";

const HOURS = 60 * 60 * 1000;

export function BirthdayWishesRail({ avitag }: { avitag: string }) {
  const router = useRouter();
  const [wishes, setWishes] = useState<WishPerson[]>([]);
  // Starts true so a slow first fetch never flashes "nothing here yet"
  // before settling — the rail only ever renders once there's at least
  // one real wish anyway (see the empty-after-load case below), so a
  // brief loading gap would otherwise read as "nobody wished them."
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchWishesFor(avitag)
      .then((data) => {
        if (!cancelled) setWishes(data);
      })
      .catch(() => {
        if (!cancelled) setWishes([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [avitag]);

  // Same reason EDeyHotRail keeps `now` in state rather than calling
  // Date.now() during render — a burn-down arc needs to visibly shrink
  // over real time, not just on next navigation.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const seenPostIds = useMemo(() => {
    const ids = new Set<string>();
    for (const person of wishes) for (const p of person.posts) if (p.seen) ids.add(p.id);
    return ids;
  }, [wishes]);

  // A post past its own 24h line is pruned client-side too, same reasoning
  // as EDeyHotRail's own identical filter — the backend already won't
  // return it on a fresh fetch, this just keeps the re-ticking clock in
  // sync between fetches.
  const rings = useMemo(
    () =>
      wishes
        .map((person) => {
          const sortedPosts = person.posts.filter((p) => p.expiresAt > now).sort((a, b) => a.expiresAt - b.expiresAt);
          return {
            person,
            sortedPosts,
            remainingMs: sortedPosts.length > 0 ? sortedPosts[0].expiresAt - now : 0,
            seen: sortedPosts.length > 0 && sortedPosts.every((p) => seenPostIds.has(p.id)),
          };
        })
        .filter((r) => r.sortedPosts.length > 0),
    [wishes, seenPostIds, now],
  );

  // Nothing to show (still loading, or genuinely zero LIVE wishes left) —
  // no empty state, no "Wishes" heading with nothing under it.
  if (loading || rings.length === 0) return null;

  return (
    <div className="mx-auto mt-6 w-full max-w-[420px] px-6 md:mt-8 md:max-w-[560px] md:px-12">
      <h2 className="mb-3 px-1 font-nunito text-sm font-extrabold text-ink dark:text-white">Wishes</h2>
      <div className="flex gap-3 overflow-x-auto pb-1 no-scrollbar">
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
                size={52}
              />
              {!seen && remainingMs < 2 * HOURS && (
                <span
                  className="absolute -top-1 right-0 rounded-full px-1 py-[1px] font-nunito text-[7px] font-extrabold text-white shadow-sm"
                  style={{ backgroundColor: "var(--hot-c)", boxShadow: "0 1px 4px rgba(255, 193, 7, 0.5)" }}
                >
                  {formatRemaining(remainingMs)}
                </span>
              )}
            </div>
            <span className="max-w-[56px] truncate font-nunito text-[9.5px] font-semibold text-ink dark:text-white">
              {person.firstName}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
