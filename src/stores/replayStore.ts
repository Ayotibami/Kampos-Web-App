import { create } from "zustand";
import { useAuthStore } from "@/stores/authStore";
import { fetchMyReplay } from "@/lib/replayApi";
import { REPLAY_YEAR } from "@/lib/replay";
import type { Gist } from "@/types";

/**
 * "Has this viewer already made their own Kampos Replay?" — asked once per
 * session (per profile) and shared by everything that cares:
 *   - the feed banner (hidden once they've done it)
 *   - the "Tick your own 2026" button under someone else's replay
 *     (turns into "See your Replay" once they've done it)
 *   - the checklist page itself (already done → straight to the posted
 *     screen instead of an empty form)
 * One fetch behind all of them, instead of each asking separately.
 */
type Status = "unknown" | "loading" | "none" | "done" | "error";

interface ReplayState {
  status: Status;
  /** Their own replay gist, once known. */
  mine: Gist | null;
  /** Which profile this answer belongs to — an avitag switch invalidates it. */
  forAvitag: string | null;
  load: (opts?: { force?: boolean }) => Promise<void>;
  /** Called right after a successful post so nothing re-asks the server. */
  setDone: (gist: Gist) => void;
  reset: () => void;
}

let inFlight: Promise<void> | null = null;

export const useReplayStore = create<ReplayState>((set, get) => ({
  status: "unknown",
  mine: null,
  forAvitag: null,

  load: async (opts) => {
    const avitag = useAuthStore.getState().avitag;
    const s = get();
    // A different profile than the one this answer was for — start over.
    if (s.forAvitag !== avitag && s.status !== "unknown") {
      set({ status: "unknown", mine: null, forAvitag: null });
    }
    const cur = get();
    if (!opts?.force && (cur.status === "done" || cur.status === "none") && cur.forAvitag === avitag) return;
    if (inFlight) return inFlight;

    set({ status: "loading" });
    inFlight = (async () => {
      try {
        const gist = await fetchMyReplay(REPLAY_YEAR);
        set({ status: gist ? "done" : "none", mine: gist, forAvitag: avitag });
      } catch {
        set({ status: "error", mine: null });
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  },

  setDone: (gist) => set({ status: "done", mine: gist, forAvitag: useAuthStore.getState().avitag }),
  reset: () => set({ status: "unknown", mine: null, forAvitag: null }),
}));
