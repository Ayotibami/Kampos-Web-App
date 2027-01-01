"use client";

import { create } from "zustand";
import type { LifeComment } from "./model";

/**
 * UI-only state for the lively comments, shared by every place that shows
 * comments (mobile sheet, desktop panel, gist page, spot sheet) so they all
 * agree: which threads are open, the two-tap delete, toasts, and the one
 * voice note that may be playing at a time.
 */

/* ---------- module-level timers / audio (not React state) ---------- */
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let delTimer: ReturnType<typeof setTimeout> | null = null;
let audio: HTMLAudioElement | null = null;
let clock: ReturnType<typeof setInterval> | null = null;

function stopAudioNow() {
  if (clock) clearInterval(clock);
  clock = null;
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
  }
  audio = null;
}

export type Speed = 1 | 1.5 | 2;

interface LifeUiState {
  /** thread roots whose replies are showing */
  open: Record<string, true>;
  delAsk: string | null;
  flashId: string | null;
  toast: string | null;
  playing: { id: string; pos: number; paused: boolean } | null;
  speeds: Record<string, Speed>;

  setOpen: (rootId: string, on: boolean) => void;
  showToast: (msg: string) => void;
  askDelete: (id: string | null) => void;
  flash: (id: string) => void;
  togglePlay: (id: string, voice: NonNullable<LifeComment["voice"]>) => void;
  cycleSpeed: (id: string) => void;
  seek: (id: string, voice: NonNullable<LifeComment["voice"]>, frac: number) => void;
  stopPlayback: () => void;
}

function startPlayback(
  id: string,
  voice: NonNullable<LifeComment["voice"]>,
  startAt: number,
  set: (p: Partial<LifeUiState>) => void,
  get: () => LifeUiState,
) {
  stopAudioNow();
  if (!voice.url) {
    set({ playing: null });
    get().showToast("Couldn't play this voice note");
    return;
  }
  const a = new Audio(voice.url);
  a.playbackRate = get().speeds[id] ?? 1;
  const fail = () => {
    stopAudioNow();
    set({ playing: null });
    get().showToast("Couldn't play this voice note");
  };
  a.onended = () => {
    stopAudioNow();
    set({ playing: null });
  };
  a.onerror = fail;
  if (startAt > 0) a.addEventListener("loadedmetadata", () => { a.currentTime = startAt; }, { once: true });
  audio = a;
  set({ playing: { id, pos: startAt, paused: false } });
  clock = setInterval(() => {
    const cur = audio;
    const p = get().playing;
    if (!cur || !p || p.id !== id || p.paused) return;
    set({ playing: { id, pos: cur.currentTime, paused: false } });
  }, 80);
  a.play().catch(fail);
}

export const useLifeUi = create<LifeUiState>((set, get) => ({
  open: {},
  delAsk: null,
  flashId: null,
  toast: null,
  playing: null,
  speeds: {},

  setOpen: (rootId, on) =>
    set((s) => {
      const open = { ...s.open };
      if (on) open[rootId] = true;
      else delete open[rootId];
      return { open };
    }),

  showToast: (msg) => {
    set({ toast: msg });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => set({ toast: null }), 2300);
  },

  askDelete: (id) => {
    set({ delAsk: id });
    if (delTimer) clearTimeout(delTimer);
    if (id) delTimer = setTimeout(() => set({ delAsk: null }), 3000);
  },

  flash: (id) => {
    set({ flashId: id });
    setTimeout(() => set((s) => (s.flashId === id ? { flashId: null } : s)), 1300);
  },

  /** play / pause. Pausing keeps the position, so play picks up where it stopped. */
  togglePlay: (id, voice) => {
    const cur = get().playing;
    if (cur?.id === id && audio) {
      if (cur.paused) {
        audio.play().catch(() => {});
        set({ playing: { ...cur, paused: false } });
      } else {
        audio.pause();
        set({ playing: { ...cur, paused: true } });
      }
      return;
    }
    startPlayback(id, voice, 0, set, get);
  },

  /** jump to a moment (0..1 of the note). On a note that isn't playing yet, starts it from there. */
  seek: (id, voice, frac) => {
    const f = Math.min(1, Math.max(0, frac));
    const t = f * voice.dur;
    const cur = get().playing;
    if (cur?.id === id && audio) {
      audio.currentTime = t;
      set({ playing: { ...cur, pos: t } });
      return;
    }
    startPlayback(id, voice, t, set, get);
  },

  cycleSpeed: (id) => {
    const cur = get().speeds[id] ?? 1;
    const next: Speed = cur === 1 ? 1.5 : cur === 1.5 ? 2 : 1;
    set((s) => ({ speeds: { ...s.speeds, [id]: next } }));
    if (get().playing?.id === id && audio) audio.playbackRate = next;
  },

  stopPlayback: () => {
    stopAudioNow();
    set({ playing: null });
  },
}));
