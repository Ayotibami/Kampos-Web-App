import { api, apiErrorMessage, type ApiEnvelope } from "@/lib/api";
import { useGistStore } from "@/stores/gistStore";
import { shrinkImage } from "@/lib/imageShrink";
import { REPLAY_GIST_TEXT, REPLAY_YEAR, parseReplay } from "@/lib/replay";
import type { Gist } from "@/types";

/**
 * Backend contract for Kampos Replay (see KamposBackend — built next):
 *
 *   GET  /gists/replay/mine?year=2026
 *        → { data: Gist | null }   the caller's own replay gist for that
 *          year, or null if they haven't posted one yet.
 *   POST /gists   { gist_text, replay: { year, ticked: number[] } }
 *        → { data: Gist }          creates the replay gist (one per
 *          account per year — a second attempt is rejected with 409).
 *   The photo then goes up exactly like any gist's media
 *   (/gists/:id/media/signature + /finalize), so it needs nothing special.
 *   Every gist the API returns carries `replay: { year, ticked, score }`
 *   (null on ordinary gists).
 */

/** The viewer's own replay for the year, or null if they haven't made one. */
export async function fetchMyReplay(year = REPLAY_YEAR): Promise<Gist | null> {
  const res = await api.get<ApiEnvelope<Gist | null>>("/gists/replay/mine", {
    params: { year },
  });
  const gist = res.data?.data ?? null;
  return gist && parseReplay(gist.replay) ? gist : null;
}

export class ReplayPostError extends Error {
  /** "exists" = they already posted this year (a second device, a
   * double-tap that got through). "offline" = no connection. */
  kind: "exists" | "offline" | "failed";
  /** Set when the replay itself WAS created but only the photo failed —
   * the screen keeps going and offers a retry for just the photo. */
  gist?: Gist;
  constructor(kind: ReplayPostError["kind"], message: string, gist?: Gist) {
    super(message);
    this.kind = kind;
    this.gist = gist;
  }
}

/** Creates the replay gist. Does NOT upload the photo — that's a separate
 * step (uploadReplayPhoto) so a photo failure can't lose the replay. */
export async function createReplay(ticked: number[]): Promise<Gist> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new ReplayPostError("offline", "Abeg connect to the internet to post your Replay.");
  }
  try {
    const gist = await useGistStore.getState().create({
      gist_text: REPLAY_GIST_TEXT,
      replay: { year: REPLAY_YEAR, ticked: [...ticked].sort((a, b) => a - b) },
    });
    if (!gist) throw new ReplayPostError("failed", "Could not post your Replay. Try again.");
    return gist;
  } catch (err) {
    if (err instanceof ReplayPostError) throw err;
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 409) {
      throw new ReplayPostError("exists", "You already posted your 2026 Replay.");
    }
    throw new ReplayPostError("failed", apiErrorMessage(err, "Could not post your Replay. Try again."));
  }
}

/** Attaches the chosen photo to an existing replay gist. Shrinks it first
 * on the device (same step the composer uses), so uploads stay quick on
 * weak data. */
export async function uploadReplayPhoto(gistId: string, file: File): Promise<Gist | undefined> {
  const small = await shrinkImage(file);
  await useGistStore.getState().uploadMedia(gistId, small, small.name || "replay.jpg");
  // The gist the store prepended at create time has no photo yet — swap in
  // the fresh copy so the feed card shows it straight away.
  const fresh = await useGistStore.getState().getFresh(gistId).catch(() => undefined);
  if (fresh) {
    useGistStore.setState((s) => ({
      items: s.items.map((g) => (g.gist_id === gistId ? { ...g, ...fresh } : g)),
    }));
  }
  return fresh;
}
