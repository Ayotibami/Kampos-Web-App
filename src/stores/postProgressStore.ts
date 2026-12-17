import { create } from "zustand";

/**
 * Live upload progress (0–100) for a post that's still being sent, keyed by
 * its placeholder id ("posting-…"). Lives outside the compose sheet because
 * that sheet closes the instant Post is tapped — the feed card showing the
 * "Pending" placeholder is what needs to display it.
 *
 * Deliberately not persisted: it describes an in-flight request that can't
 * survive a reload anyway.
 */
interface PostProgressState {
  byId: Record<string, number>;
  set: (id: string, percent: number) => void;
  clear: (id: string) => void;
}

export const usePostProgressStore = create<PostProgressState>((set) => ({
  byId: {},
  set: (id, percent) =>
    set((s) => {
      const clamped = Math.min(100, Math.max(0, Math.round(percent)));
      return s.byId[id] === clamped ? s : { byId: { ...s.byId, [id]: clamped } };
    }),
  clear: (id) =>
    set((s) => {
      if (!(id in s.byId)) return s;
      const next = { ...s.byId };
      delete next[id];
      return { byId: next };
    }),
}));

/** The upload percent for this placeholder, or undefined when none is being tracked. */
export function usePostProgress(id: string): number | undefined {
  return usePostProgressStore((s) => s.byId[id]);
}
