"use client";

/**
 * The "very dramatic" tick — everything that isn't React state: confetti,
 * emoji confetti, sparks, the shine sweep, the flying "+1", the screen
 * shake, milestone banners, and the little synthesized sounds.
 *
 * Plain DOM + Web Animations on purpose: these are one-shot effects fired
 * from a click handler on elements React already rendered, so keeping
 * them out of React state means a tick never causes a re-render storm.
 *
 * Sound respects the app's own "sound effects" setting (soundStore) — no
 * separate toggle here. Motion respects prefers-reduced-motion: reduced
 * users still get the sound/haptic tick, just none of the flashing.
 */

import type confettiType from "canvas-confetti";
import type { Options as ConfettiOptions } from "canvas-confetti";
import { useSoundStore } from "@/stores/soundStore";

const PALETTE = ["#ffd45e", "#0bb0ff", "#165abf", "#ff7ab6", "#7bf0a0", "#ffffff"];
const PENTATONIC = [0, 2, 4, 7, 9];

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ---- confetti (lazy — the package is only needed on this page) ----------
type Fire = (opts?: ConfettiOptions) => void;
type ConfettiLib = typeof confettiType;
let confettiLib: ConfettiLib | null = null;
let loading: Promise<void> | null = null;
let fireFn: Fire | null = null;
let fxCanvas: HTMLCanvasElement | null = null;

/** Mounts one full-viewport canvas above the page (pointer-events none)
 * and loads canvas-confetti into it. Safe to call repeatedly. */
export function initFx(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  if (!loading) {
    loading = import("canvas-confetti")
      .then((mod) => {
        const lib = (mod.default ?? mod) as unknown as ConfettiLib;
        confettiLib = lib;
        const canvas = document.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        canvas.style.cssText =
          "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:60";
        document.body.appendChild(canvas);
        fxCanvas = canvas;
        fireFn = lib.create(canvas, { resize: true, useWorker: false, disableForReducedMotion: true }) as unknown as Fire;
      })
      .catch(() => {
        loading = null; // the effects are a bonus — never block the page on them
      });
  }
  return loading ?? Promise.resolve();
}

export function disposeFx(): void {
  try {
    if (fxCanvas) fxCanvas.remove();
  } catch {
    /* already gone */
  }
  fxCanvas = null;
  fireFn = null;
  confettiLib = null;
  loading = null;
}

function originOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return {
    x: (r.left + r.width / 2) / window.innerWidth,
    y: (r.top + r.height / 2) / window.innerHeight,
  };
}

// ---- sound ---------------------------------------------------------------
let audio: AudioContext | null = null;

function note(semi: number, when = 0, dur = 0.3, vol = 0.22, type: OscillatorType = "triangle"): void {
  if (!useSoundStore.getState().enabled) return;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audio = audio ?? new Ctor();
    if (audio.state === "suspended") void audio.resume();
    const t = audio.currentTime + when;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = 392 * Math.pow(2, semi / 12);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    /* sound is optional */
  }
}

function vibrate(pattern: number | number[]): void {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    /* no haptics */
  }
}

/** Rising pentatonic blip — each tick lands on the next note up. */
export function tickSound(count: number): void {
  const k = Math.max(0, count - 1);
  const semi = PENTATONIC[k % 5] + 12 * (Math.floor(k / 5) % 3);
  note(semi);
  note(semi + 12, 0.05, 0.18, 0.08, "sine");
}

export function fanfareSound(): void {
  [0, 4, 7, 12, 16].forEach((s, i) => note(s + 12, i * 0.075, 0.38, 0.2));
}

export function photoSound(): void {
  note(12);
  note(16, 0.07);
  note(19, 0.14);
}

export function untickSound(): void {
  note(-2, 0, 0.12, 0.1, "sine");
}

// ---- small DOM effects ---------------------------------------------------
function sparks(box: HTMLElement): void {
  for (let i = 0; i < 14; i++) {
    const s = document.createElement("i");
    s.style.cssText = `position:absolute;left:50%;top:50%;width:7px;height:7px;border-radius:99px;pointer-events:none;background:${PALETTE[i % 3]}`;
    box.appendChild(s);
    const a = (i / 14) * Math.PI * 2;
    const d = 38 + Math.random() * 18;
    const anim = s.animate(
      [
        { transform: "translate(-50%,-50%) scale(1.2)", opacity: 1 },
        {
          transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d}px)) scale(0)`,
          opacity: 0,
        },
      ],
      { duration: 560, easing: "cubic-bezier(.1,.8,.3,1)" },
    );
    anim.onfinish = () => s.remove();
  }
}

function shine(row: HTMLElement): void {
  const wrap = document.createElement("span");
  wrap.style.cssText = "position:absolute;inset:0;border-radius:inherit;overflow:hidden;pointer-events:none";
  const bar = document.createElement("i");
  bar.style.cssText =
    "position:absolute;top:-10%;bottom:-10%;left:0;width:34%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.95),transparent)";
  wrap.appendChild(bar);
  row.appendChild(wrap);
  const anim = bar.animate(
    [{ transform: "translateX(-130%) skewX(-20deg)" }, { transform: "translateX(380%) skewX(-20deg)" }],
    { duration: 700, easing: "ease-out" },
  );
  anim.onfinish = () => wrap.remove();
}

function flyPlusOne(from: HTMLElement, to: HTMLElement | null, onLand: () => void): void {
  if (!to) return;
  const a = from.getBoundingClientRect();
  const t = to.getBoundingClientRect();
  const chip = document.createElement("div");
  chip.textContent = "+1";
  chip.style.cssText =
    "position:fixed;z-index:61;pointer-events:none;background:#ffd45e;color:#0b2a6b;font-weight:900;font-size:18px;padding:6px 13px;border-radius:99px;box-shadow:0 10px 22px -8px rgba(11,42,107,.6),0 0 0 3px #fff";
  chip.style.left = `${a.left + a.width / 2}px`;
  chip.style.top = `${a.top + a.height / 2}px`;
  document.body.appendChild(chip);
  const dx = t.left + t.width / 2 - (a.left + a.width / 2);
  const dy = t.top + t.height / 2 - (a.top + a.height / 2);
  const end = `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.6)`;
  const anim = chip.animate(
    [
      { transform: "translate(-50%,-50%) scale(.3) rotate(-12deg)", opacity: 0 },
      { transform: "translate(-50%,-90%) scale(1.5) rotate(6deg)", opacity: 1, offset: 0.22 },
      { transform: end, opacity: 1, offset: 0.88 },
      { transform: end, opacity: 0 },
    ],
    { duration: 900, easing: "cubic-bezier(.55,0,.25,1)" },
  );
  anim.onfinish = () => {
    chip.remove();
    onLand();
  };
}

export function pulseRing(ring: HTMLElement | null, num: HTMLElement | null): void {
  ring?.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.32) rotate(-6deg)" }, { transform: "scale(1)" }],
    { duration: 420, easing: "cubic-bezier(.3,1.7,.5,1)" },
  );
  num?.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.6)", color: "#e0a800" }, { transform: "scale(1)" }],
    { duration: 420 },
  );
}

function shake(el: HTMLElement | null, px: number, ms: number): void {
  el?.animate(
    [
      { transform: "translate(0,0)" },
      { transform: `translate(${-px}px,${px * 0.6}px)` },
      { transform: `translate(${px}px,${-px * 0.6}px)` },
      { transform: `translate(${-px * 0.6}px,${-px * 0.4}px)` },
      { transform: `translate(${px * 0.4}px,${px * 0.3}px)` },
      { transform: "translate(0,0)" },
    ],
    { duration: ms, easing: "ease-out" },
  );
}

function banner(title: string, sub: string): void {
  const b = document.createElement("div");
  b.setAttribute("role", "status");
  b.style.cssText =
    "position:fixed;left:50%;top:40%;z-index:62;pointer-events:none;background:#0b2a6b;color:#fff;padding:16px 26px;border-radius:26px;text-align:center;box-shadow:0 26px 50px -12px rgba(11,42,107,.75),0 0 0 4px #ffd45e;white-space:nowrap;font-family:inherit";
  const h = document.createElement("b");
  h.textContent = title;
  h.style.cssText = "display:block;font-size:30px;font-weight:900;color:#ffd45e;letter-spacing:-.3px";
  const s = document.createElement("span");
  s.textContent = sub;
  s.style.cssText = "font-size:15px;font-weight:800";
  b.append(h, s);
  document.body.appendChild(b);
  const base = "translate(-50%,-50%)";
  const anim = b.animate(
    [
      { transform: `${base} scale(.2) rotate(-10deg)`, opacity: 0 },
      { transform: `${base} scale(1.18) rotate(3deg)`, opacity: 1, offset: 0.22 },
      { transform: `${base} scale(1) rotate(0)`, opacity: 1, offset: 0.32 },
      { transform: `${base} scale(1) rotate(0)`, opacity: 1, offset: 0.8 },
      { transform: "translate(-50%,-70%) scale(.9)", opacity: 0 },
    ],
    { duration: 2000, easing: "ease-out" },
  );
  anim.onfinish = () => b.remove();
}

function cannons(big: boolean): void {
  const fire = fireFn;
  if (!fire) return;
  const side = (x: number, angle: number) =>
    fire({
      particleCount: big ? 7 : 55,
      angle,
      spread: 72,
      startVelocity: big ? 62 : 56,
      origin: { x, y: 1.02 },
      colors: PALETTE,
      ticks: 220,
      gravity: 1,
      scalar: 1.1,
    });
  if (!big) {
    side(0, 60);
    side(1, 120);
    return;
  }
  const end = performance.now() + 1700;
  const frame = () => {
    side(0, 60);
    side(1, 120);
    if (performance.now() < end) requestAnimationFrame(frame);
  };
  frame();
}

const MILESTONES: Record<number, [string, string]> = {
  5: ["POST UNLOCKED 🔓", "5 ticked. You can continue any time."],
  10: ["HALFWAY 🔥", "10 of 20. Do not stop now."],
  15: ["BIG YEAR 🚀", "15 of 20. Almost there."],
  20: ["LEGEND 👑", "All 20. Nobody does it like you."],
};

export interface TickTargets {
  row: HTMLElement;
  box: HTMLElement;
  emoji: string;
  ring: HTMLElement | null;
  ringNum: HTMLElement | null;
  /** The page's own root, shaken on milestones. */
  page: HTMLElement | null;
  cta: HTMLElement | null;
}

/** Everything that happens the moment a row gets ticked. `count` is the
 * new total (this tick included). */
export function celebrateTick(count: number, t: TickTargets): void {
  vibrate(count % 5 === 0 ? [20, 40, 30] : 14);
  tickSound(count);
  if (prefersReducedMotion()) return;

  shine(t.row);
  sparks(t.box);
  flyPlusOne(t.box, t.ring, () => pulseRing(t.ring, t.ringNum));
  shake(t.page, 2, 240);

  const fire = fireFn;
  if (fire && confettiLib) {
    const origin = originOf(t.box);
    fire({ particleCount: 46, spread: 360, startVelocity: 30, ticks: 80, gravity: 0.9, origin, colors: PALETTE, scalar: 0.9 });
    const maker = (confettiLib as unknown as { shapeFromText?: (o: { text: string; scalar: number }) => unknown })
      .shapeFromText;
    if (maker) {
      const shape = maker({ text: t.emoji, scalar: 2.4 });
      fire({
        particleCount: 14,
        spread: 110,
        startVelocity: 42,
        angle: 100,
        ticks: 110,
        gravity: 0.8,
        origin,
        shapes: [shape as never],
        scalar: 2.4,
        flat: true,
      });
    }
  }

  const m = MILESTONES[count];
  if (m) {
    banner(m[0], m[1]);
    shake(t.page, count === 20 ? 8 : 5, 420);
    cannons(count === 20);
    fanfareSound();
    if (count === 5) {
      t.cta?.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(1.18) rotate(-3deg)" },
          { transform: "scale(.96) rotate(2deg)" },
          { transform: "scale(1)" },
        ],
        { duration: 600, easing: "ease-out" },
      );
    }
  }
}

/** Confetti + chime when a photo lands on the polaroid. */
export function celebratePhoto(target: HTMLElement | null): void {
  vibrate([14, 30, 14]);
  photoSound();
  if (prefersReducedMotion() || !fireFn || !target) return;
  const origin = originOf(target);
  fireFn({ particleCount: 80, spread: 100, startVelocity: 40, origin, colors: PALETTE, ticks: 130 });
  fireFn({
    particleCount: 24,
    spread: 70,
    startVelocity: 30,
    origin: { x: origin.x, y: origin.y - 0.1 },
    colors: ["#ffd45e"],
    shapes: ["star"],
    scalar: 1.3,
  });
}

/** Big finish when the replay actually goes live. */
export function celebratePosted(): void {
  vibrate([20, 40, 30, 40, 50]);
  fanfareSound();
  if (prefersReducedMotion()) return;
  cannons(false);
  window.setTimeout(() => cannons(false), 350);
}
