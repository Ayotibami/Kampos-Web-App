"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/authStore";
import { useReplayStore } from "@/stores/replayStore";
import { REPLAY_PATH, consumeReplayIntent } from "@/lib/replay";

/**
 * The feed's own door into Kampos Replay. Two jobs, one fetch:
 *
 *  1. Picks up a guest's earlier "I want to tick mine" (set when they
 *     tapped the button on a shared replay, or opened /yearchecklist while
 *     signed out) and carries them on to the checklist exactly once, now
 *     that they're signed in. Done here — not on a login/signup page —
 *     because every route in (login, signup → verify → setup-profile) ends
 *     at /feed.
 *  2. Shows a banner to anyone who hasn't made their replay yet. Gone once
 *     they have.
 */
export function ReplayFeedEntry({ withBanner = true }: { withBanner?: boolean }) {
  const router = useRouter();
  const isActive = useAuthStore((s) => !!s.user && !!s.avitag);
  const status = useReplayStore((s) => s.status);
  const win = useReplayStore((s) => s.win);
  const load = useReplayStore((s) => s.load);

  useEffect(() => {
    if (!isActive) return;
    // Check the flag before anything else; it clears itself when read.
    if (consumeReplayIntent()) {
      router.replace(REPLAY_PATH);
      return;
    }
    void load();
  }, [isActive, load, router]);

  if (!withBanner || !isActive || status !== "none" || !win || win.phase !== "open") return null;

  return (
    <Link
      href={REPLAY_PATH}
      data-testid="replay-banner"
      className="mb-3 flex items-center gap-3 overflow-hidden rounded-3xl bg-[radial-gradient(80%_120%_at_100%_0%,rgba(11,176,255,0.55),rgba(11,176,255,0)_60%),linear-gradient(135deg,#0a49c2,#1f68d0)] px-4 py-3.5 font-nunito text-white shadow-[0_14px_26px_-16px_rgba(22,90,191,0.9)] transition active:scale-[0.985]"
    >
      <span
        aria-hidden="true"
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-[26px]"
      >
        🎬
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <b className="block text-[17px] font-black tracking-tight">Kampos Replay {win.year}</b>
        <span className="text-[13.5px] font-bold text-white/85">Tick what you did this year and see your score. Closes in {win.daysUntilClose} {win.daysUntilClose === 1 ? "day" : "days"}.</span>
      </span>
      <span className="shrink-0 rounded-full bg-[#ffd45e] px-3.5 py-2 text-[13.5px] font-black text-[#0b2a6b]">
        Tick mine
      </span>
    </Link>
  );
}
