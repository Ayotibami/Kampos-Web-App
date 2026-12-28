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
      className="relative mb-3 block overflow-hidden rounded-3xl bg-[#ffd45e] p-4 font-nunito text-[#0b2a6b] shadow-[0_14px_24px_-16px_rgba(180,130,0,0.9)] transition active:scale-[0.985]"
    >
      <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 h-[120px] w-[120px] rounded-full bg-[#165abf]/[0.12]" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-9 right-[50px] h-[70px] w-[70px] rounded-full bg-[#165abf]/[0.12]" />
      <span className="relative block text-[12px] font-black tracking-[0.16em]">YEAR END</span>
      <b className="relative mt-0.5 block text-[30px] font-black leading-none tracking-[-1px]">
        Replay{" "}
        <span className="bg-[linear-gradient(transparent_58%,#ffffff_58%)] px-[3px]">{win.year}</span>
      </b>
      <span className="relative mt-1.5 block max-w-[250px] text-[14px] font-extrabold leading-snug">
        Wetin sup this year? Oya, let&apos;s replay it on Kampos.
      </span>
      <span className="relative mt-3 flex items-center gap-2.5">
        <span className="rounded-full bg-[#165abf] px-4 py-2.5 text-[14px] font-black text-white">Tick mine</span>
        <span className="rounded-full bg-white/65 px-3 py-[7px] text-[13px] font-black">
          {win.daysUntilClose} {win.daysUntilClose === 1 ? "day" : "days"} left
        </span>
      </span>
    </Link>
  );
}
