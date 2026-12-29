"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/authStore";
import { useReplayStore } from "@/stores/replayStore";
import { mediaFit } from "@/lib/media";
import {
  REPLAY_GROUPS,
  REPLAY_PATH,
  REPLAY_TOTAL,
  firstTicked,
  markReplayIntent,
  parseReplay,
  replayTitle,
  openingDateText,
} from "@/lib/replay";
import type { Gist } from "@/types";

const ARROW = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const TICK = (
  <svg
    width="13"
    height="13"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#fff"
    strokeWidth="4.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

/** How many ticked rows the feed card shows before "+ N more". */
const FEED_ROWS = 5;

/**
 * A Kampos Replay gist, drawn in place of the usual text/media/poll body —
 * on the feed, on profiles, in the swipe stack and on the shared page.
 *
 *  - "feed"  (default): the photo hero, the first five ticked things, a
 *    "See full replay" button and a button to make your own.
 *  - "full": every item, LIFE and CAMPUS side by side down the page, the
 *    tier, and the make-your-own button. Used on the shared-link page.
 *
 * Renders nothing for a gist whose `replay` field is missing or garbled —
 * callers check `parseReplay(gist.replay)` first and fall back to their
 * normal body, so a bad row can never blank a card.
 */
export function ReplayCard({ gist, variant = "feed" }: { gist: Gist; variant?: "feed" | "full" }) {
  const replay = parseReplay(gist.replay);
  const router = useRouter();
  const viewerAvitag = useAuthStore((s) => s.avitag);
  const isLoggedIn = useAuthStore((s) => !!s.user);
  const myStatus = useReplayStore((s) => s.status);
  const loadMine = useReplayStore((s) => s.load);
  const win = useReplayStore((s) => s.win);
  const loadWindow = useReplayStore((s) => s.loadWindow);
  const hasReplay = !!replay;
  // One shared answer to "have I made mine yet?" — decides whether the
  // button below says Tick your own or See your Replay.
  useEffect(() => {
    if (!hasReplay) return;
    void loadWindow(); // everyone, guests too: is Replay open and for which year
    if (isLoggedIn && viewerAvitag) void loadMine();
  }, [hasReplay, isLoggedIn, viewerAvitag, loadMine, loadWindow]);
  if (!replay) return null;
  const iHaveMine = isLoggedIn && myStatus === "done";

  const isOwn = !!viewerAvitag && gist.avitag === viewerAvitag;
  const photo = gist.media?.find((m) => m.media_type !== "VIDEO") ?? null;
  const tier = replayTitle(replay.ticked);
  const ticked = new Set(replay.ticked);
  const shown = firstTicked(replay, FEED_ROWS);
  const more = Math.max(0, replay.score - shown.length);
  const handle = gist.is_anonymous ? "their" : `${gist.avitag}\u2019s`;

  const makeOwn = () => {
    if (isLoggedIn) {
      router.push(REPLAY_PATH);
      return;
    }
    if (win?.phase !== "open") {
      // Replay is closed: just invite them in, no checklist to carry on to.
      router.push("/signup");
      return;
    }
    // A stranger on a shared link: sign up first, then the feed carries them
    // straight on to the checklist (see ReplayIntentRedirect).
    markReplayIntent();
    router.push("/signup");
  };

  return (
    <div data-testid="replay-card" className="font-nunito">
      {/* Photo hero — or a brand panel when there's no photo (they skipped
          it, or it's still uploading). */}
      <div
        className="relative mb-3 aspect-[4/3.1] w-full overflow-hidden rounded-3xl bg-[#17113f] shadow-[0_18px_30px_-18px_rgba(11,42,107,0.6)]"
        data-testid="replay-hero"
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaFit(photo.media_url, 1080)}
            alt={`${gist.avitag}'s photo of the year`}
            className="h-full w-full scale-[1.04] object-cover motion-safe:animate-[rp-kenburns_9s_ease-in-out_infinite_alternate]"
            draggable={false}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(90%_70%_at_100%_0%,rgba(11,176,255,0.55),rgba(11,176,255,0)_60%),linear-gradient(160deg,#0a49c2,#165abf_55%,#0e3e87)] text-7xl">
            <span aria-hidden="true">🎓</span>
          </div>
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(180deg,rgba(11,42,107,0.28)_0,rgba(11,42,107,0)_32%,rgba(8,20,58,0)_48%,rgba(8,20,58,0.88)_100%)]"
        />
        <div className="absolute right-3 top-3 flex items-baseline gap-[3px] rounded-full border-2 border-dashed border-[#e0a800] bg-[#fffaea]/95 px-3.5 py-1.5 text-[#0b2a6b] shadow-[0_8px_18px_-8px_rgba(0,0,0,0.6)]">
          <strong className="text-2xl font-black leading-none" data-testid="replay-score">
            {replay.score}
          </strong>
          <span className="text-[13px] font-extrabold text-[#8a6a00]">/ {REPLAY_TOTAL}</span>
        </div>
        <div className="absolute bottom-3.5 left-4 text-white">
          <div className="text-xs font-black uppercase tracking-[2px] text-white/80">Kampos</div>
          <div className="mt-0.5 text-4xl font-black leading-none tracking-tight">
            <span className="bg-[linear-gradient(rgba(255,200,40,0.9),rgba(255,200,40,0.9))] bg-[length:100%_36%] bg-[position:0_92%] bg-no-repeat px-0.5">
              Replay
            </span>{" "}
            {replay.year}
          </div>
          {variant === "full" && (
            <div className="mt-2 inline-block rounded-full bg-[#ffd45e] px-3 py-1 text-xs font-black text-[#0b2a6b]">
              {tier}
            </div>
          )}
        </div>
      </div>

      {variant === "feed" ? (
        <>
          <ul className="flex flex-col gap-[7px]">
            {shown.map((item, i) => (
              <li
                key={item.id}
                style={{ animationDelay: `${(0.15 + i * 0.05).toFixed(2)}s` }}
                className="flex h-[50px] items-center gap-3 rounded-2xl border-[1.5px] border-line bg-surface-2 px-2.5 motion-safe:animate-[rp-cell-in_0.45s_ease_both]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#fffaea] text-[17px] dark:bg-white/10">
                  {item.emoji}
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-extrabold text-ink">{item.label}</span>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-brand">{TICK}</span>
              </li>
            ))}
          </ul>
          {more > 0 && <div className="pt-3 text-center text-[13.5px] font-black text-muted">+ {more} more ticked</div>}
          <Link
            onClick={(e) => e.stopPropagation()}
            href={`/gist/${encodeURIComponent(gist.gist_id)}`}
            className="mt-2.5 flex h-[50px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#b9c9e8] bg-surface-2 text-base font-black text-brand transition hover:bg-brand/5 active:scale-[0.97] dark:border-white/20"
          >
            See {handle} full replay {ARROW}
          </Link>
        </>
      ) : (
        <div className="mt-4 flex flex-col gap-5" data-testid="replay-full-list">
          {REPLAY_GROUPS.map((g) => {
            const got = g.items.filter((i) => ticked.has(i.id)).length;
            return (
              <section key={g.key}>
                <div className="mb-1.5 flex items-center gap-2">
                  <b className="text-[13.5px] font-black tracking-[0.13em] text-brand">{g.title}</b>
                  <span className="text-[13px] font-bold text-muted">{g.sub}</span>
                  <em className="ml-auto rounded-full bg-brand/10 px-2.5 py-[3px] text-[12.5px] font-black not-italic text-brand-dark dark:text-brand-light">
                    {got}/{g.items.length}
                  </em>
                </div>
                <ul>
                  {g.items.map((item) => {
                    const on = ticked.has(item.id);
                    return (
                      <li
                        key={item.id}
                        data-on={on ? "1" : "0"}
                        className="flex min-h-[46px] items-center gap-3 border-b border-line py-1.5 last:border-b-0"
                      >
                        <span className={`w-[30px] text-center text-[19px] ${on ? "" : "opacity-45"}`}>{item.emoji}</span>
                        <span className={`flex-1 text-[14.5px] leading-snug ${on ? "font-extrabold text-ink" : "font-bold text-muted"}`}>
                          {item.line}
                        </span>
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-lg ${
                            on ? "bg-brand" : "border-[2.5px] border-line"
                          }`}
                          aria-label={on ? "Done" : "Not done"}
                        >
                          {on ? TICK : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {!isOwn && win && (win.phase === "open" || !isLoggedIn) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            makeOwn();
          }}
          data-testid="replay-make-own"
          className="rp-glow mt-2.5 flex h-14 w-full items-center justify-center gap-2.5 rounded-[18px] bg-[linear-gradient(180deg,#1f68d0,#165abf)] text-[17.5px] font-black text-white transition active:scale-[0.97]"
        >
          {win?.phase !== "open"
            ? "Join Kampos"
            : iHaveMine
              ? `See your Replay ${win.year}`
              : `Tick your own ${win.year}`}{" "}
          {ARROW}
        </button>
      )}

      {/* Closed and signed in: no button, so say why instead of leaving a gap. */}
      {!isOwn && isLoggedIn && variant === "full" && win?.phase === "closed" && (
        <p data-testid="replay-closed-line" className="mt-3 text-center text-[13.5px] font-bold text-muted">
          Replay opens again {openingDateText(win)}
        </p>
      )}
    </div>
  );
}
