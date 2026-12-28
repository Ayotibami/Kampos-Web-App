"use client";

import { useRef } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useSoundStore } from "@/stores/soundStore";
import {
  REPLAY_GROUPS,
  REPLAY_MIN_TICKS,
  REPLAY_TOTAL,
  replayTier,
} from "@/lib/replay";
import { celebrateTick, untickSound } from "./replayFx";
import { ReplayTopBar } from "./ReplayTopBar";

const RING_C = 144.5; // circumference of the r=23 progress ring

const CHECK = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="rp-tick" d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

/**
 * Step 1 — tick what you did this year. A full page (not a pop-up):
 * description, LIFE and CAMPUS rows, and a bottom dock with the progress
 * ring, the tier and the Continue button, which unlocks at five ticks.
 */
export function ChecklistStep({
  year,
  ticked,
  onToggle,
  onContinue,
  onBack,
}: {
  /** The Replay year that is open (the server decides). */
  year: number;
  ticked: Set<number>;
  onToggle: (id: number) => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const soundOn = useSoundStore((s) => s.enabled);
  const toggleSound = useSoundStore((s) => s.toggle);
  const pageRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const ringNumRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);

  const count = ticked.size;
  const can = count >= REPLAY_MIN_TICKS;
  const tier = replayTier(count);

  const handleRow = (e: React.MouseEvent<HTMLButtonElement>, id: number, emoji: string) => {
    const row = e.currentTarget;
    const wasOn = ticked.has(id);
    onToggle(id);
    if (wasOn) {
      untickSound();
      return;
    }
    row.classList.remove("rp-pulse");
    void row.offsetWidth; // restart the animation if tapped again quickly
    row.classList.add("rp-pulse");
    window.setTimeout(() => row.classList.remove("rp-pulse"), 1000);
    const box = row.querySelector<HTMLElement>(".rp-box");
    if (!box) return;
    celebrateTick(count + 1, {
      row,
      box,
      emoji,
      ring: ringRef.current,
      ringNum: ringNumRef.current,
      page: pageRef.current,
      cta: ctaRef.current,
    });
  };

  return (
    <div ref={pageRef} className="relative min-h-dvh pb-[132px]">
      <ReplayTopBar
        onBack={onBack}
        backLabel="Back to the feed"
        right={
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={soundOn}
            aria-label={soundOn ? "Turn sound off" : "Turn sound on"}
            data-testid="replay-sound"
            className="flex h-10 w-10 items-center justify-center rounded-full text-ink transition hover:bg-brand/10 dark:text-white"
          >
            {soundOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5 opacity-60" />}
          </button>
        }
      />

      <div className="mx-auto w-full max-w-[520px] px-[18px]">
        <h1 className="mt-6 font-nunito text-[50px] font-black leading-[0.98] tracking-[-1.5px] text-brand">
          Kampos
          <span className="block text-ink">
            <b className="bg-[linear-gradient(rgba(255,200,40,0.9),rgba(255,200,40,0.9))] bg-[length:100%_36%] bg-[position:0_92%] bg-no-repeat px-[3px] font-black">
              Replay
            </b>{" "}
            {year}
          </span>
        </h1>
        <p className="mt-[22px] font-nunito text-[15.5px] font-bold leading-[1.55] text-muted">
          Oya, it&apos;s time to tell us what you did this {year} and replay it in your head, so you remember how
          the year was: the little moments, the aura farming, the W&apos;s, and the time your crush snubbed you and you
          could just scream &ldquo;Jehovah!&rdquo; But for we at Kampos, we just want to put the spotlight on you,
          &apos;cause yeahhh, you really made the year amazing for us all.
        </p>
        <p className="mt-3.5 font-nunito text-[15px] font-black text-ink">Tick what you did this year. No cap 😂</p>

        <div className="mt-5 flex flex-col gap-6">
          {REPLAY_GROUPS.map((g) => {
            const got = g.items.filter((i) => ticked.has(i.id)).length;
            return (
              <section key={g.key} aria-label={g.title}>
                <div className="mb-3 flex items-center gap-2 px-0.5">
                  <b className="font-nunito text-sm font-black tracking-[0.13em] text-brand">{g.title}</b>
                  <span className="font-nunito text-[13.5px] font-bold text-muted">{g.sub}</span>
                  <em
                    data-testid={`replay-count-${g.key}`}
                    className="ml-auto rounded-full bg-brand/10 px-[11px] py-[3px] font-nunito text-[12.5px] font-black not-italic text-brand-dark dark:text-brand-light"
                  >
                    {got}/{g.items.length}
                  </em>
                </div>
                <div className="flex flex-col gap-2.5">
                  {g.items.map((item) => {
                    const on = ticked.has(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`replay-row-${item.id}`}
                        data-on={on ? "1" : "0"}
                        aria-pressed={on}
                        onClick={(e) => handleRow(e, item.id, item.emoji)}
                        className={`rp-row relative flex h-[62px] w-full items-center gap-3 rounded-[19px] border-[1.5px] px-3.5 pl-[11px] text-left font-nunito transition-[transform,box-shadow] duration-200 active:scale-[0.98] ${
                          on
                            ? "border-[#ffd45e] bg-[#fffaea] shadow-[0_0_0_1px_#ffd45e,0_12px_22px_-14px_rgba(255,170,0,0.7)] dark:bg-[#2a2410]"
                            : "border-line bg-surface-2 shadow-[0_8px_16px_-12px_rgba(22,90,191,0.45)]"
                        }`}
                      >
                        <span
                          className={`rp-bub flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] text-[21px] transition-colors duration-300 ${
                            on ? "bg-[#ffeeb8] dark:bg-[#4a3f12]" : "bg-brand/10"
                          }`}
                          aria-hidden="true"
                        >
                          {item.emoji}
                        </span>
                        <span className="min-w-0 flex-1 text-base font-extrabold text-ink">{item.label}</span>
                        <span
                          className={`rp-box relative flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] border-[2.5px] transition-colors ${
                            on ? "border-[#1d57c9] bg-[#1d57c9]" : "border-[#b9c9e8] bg-surface-2 dark:border-white/25"
                          }`}
                          aria-hidden="true"
                        >
                          <span className={on ? "opacity-100" : "opacity-0"}>{CHECK}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* Bottom dock */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[max(16px,env(safe-area-inset-bottom,0px))] pt-3 shadow-[0_-14px_30px_-18px_rgba(17,32,54,0.3)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[520px] items-center gap-3.5 px-[18px]">
          <div ref={ringRef} className="relative h-14 w-14 shrink-0" aria-hidden="true">
            <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90">
              <circle cx="28" cy="28" r="23" fill="none" strokeWidth="6" className="stroke-brand/15" />
              <circle
                cx="28"
                cy="28"
                r="23"
                fill="none"
                strokeWidth="6"
                strokeLinecap="round"
                stroke="#165abf"
                strokeDasharray={RING_C}
                strokeDashoffset={(RING_C * (1 - count / REPLAY_TOTAL)).toFixed(1)}
                style={{ transition: "stroke-dashoffset .5s cubic-bezier(.3,1.4,.5,1)" }}
              />
            </svg>
            <em
              ref={ringNumRef}
              data-testid="replay-ring-count"
              className="absolute inset-0 flex items-center justify-center font-nunito text-lg font-black not-italic text-ink"
            >
              {count}
            </em>
          </div>
          <div className="min-w-0 flex-1 font-nunito leading-tight">
            <div data-testid="replay-tier" className="text-[11.5px] font-black uppercase tracking-[0.12em] text-muted">
              {tier}
            </div>
            <div className="text-xl font-black text-ink">
              <span data-testid="replay-score">{count}</span>
              <small className="ml-1 text-sm font-extrabold text-muted">/ {REPLAY_TOTAL}</small>
            </div>
          </div>
          <button
            ref={ctaRef}
            type="button"
            data-testid="replay-continue"
            disabled={!can}
            onClick={onContinue}
            className={`flex h-[54px] items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-6 font-nunito text-[17px] font-black text-white transition active:scale-[0.97] ${
              can
                ? "rp-glow bg-[linear-gradient(180deg,#1f68d0,#165abf)]"
                : "bg-brand/40"
            }`}
          >
            {can ? (
              <>
                Continue
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </>
            ) : (
              `Tick ${REPLAY_MIN_TICKS - count} more`
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
