import { create } from "zustand";
import axios from "axios";
import { api, apiErrorMessage, type ApiEnvelope } from "@/lib/api";
import { uploadMediaWithPoster, type MediaUploadSignature, type MediaUploadResult } from "@/lib/media";
import { useAuthStore } from "@/stores/authStore";

export type MediaUploadStage = "draft" | "signature" | "upload" | "finalize";
export class SpotUploadError extends Error {
  stage: MediaUploadStage;
  constructor(stage: MediaUploadStage, message: string) {
    super(message);
    this.stage = stage;
  }
}

/** Same "fire a window event, let GistActionToast.tsx show the pill" pattern
 * gistStore's own notifyActionSucceeded uses — a report is deliberate and
 * infrequent enough to deserve real confirmation, unlike like/comment/share
 * which stay silent. Named/typed separately from GistActionSuccess (not
 * reusing the "gist" event) since this genuinely isn't a gist action. */
export type SpotActionSuccess = "reported" | "posted" | "deleted";
export function notifySpotActionSucceeded(action: SpotActionSuccess) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<SpotActionSuccess>("kampos:spot-action-succeeded", { detail: action }));
}

/** What the backend's spot rows actually look like — see
 * KamposBackend/src/modules/spot/spot.repo.ts's SpotWithCounts. */
export interface Spot {
  spot_id: string;
  avitag: string;
  caption: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  status: "DRAFT" | "ACTIVE" | "REJECTED" | "REMOVED";
  created_at: string;
  campus_tag: string | null;
  major_tag: string | null;
  level: number | null;
  first_name: string | null;
  image_url: string | null;
  reactions_count: number;
  comments_count: number;
  views_count: number;
  shares_count: number;
  /** 'LIKE' or null — Spot only ever sends/shows 'LIKE', see backend's own
   * doc on why the column technically allows the full reaction enum. */
  my_reaction: string | null;
  /** Persisted — survives reload, drives the flag button's disabled state. */
  my_report: boolean;
  _feed_cursor?: string;
}

export interface SpotComment {
  comment_id: string;
  spot_id: string;
  avitag: string;
  text: string;
  commented_at: string;
  first_name: string | null;
  last_name: string | null;
  campus_tag: string | null;
  major_tag: string | null;
  image_url: string | null;
  reactions_count: number;
  /** 'LOVE' or null — a single tap-to-like, same shape and same reused
   * generic `reactions` table (entity_type: 'COMMENT') gist comments
   * already react against. See KamposBackend's spot-comment.repo.ts. */
  my_reaction: string | null;
  /** Reply plumbing — same meaning as the gist Comment's fields. */
  parent_comment_id?: string | null;
  root_comment_id?: string | null;
  depth?: number;
  /** Top-level comments only: replies at every depth underneath. */
  reply_count?: number;
  /** Same "lively" fields as gist comments (GIF, sticker, voice note, chip, big emoji, pin, author heart). */
  kind?: "text" | "gif" | "sticker" | "voice" | "chip" | "big";
  payload?: Record<string, unknown> | null;
  pinned?: boolean;
  author_liked?: boolean;
}

/** Builds a realistic placeholder comment from the viewer's own already-
 * known profile data (first_name/campus_tag/major_tag/image_url — the same
 * fields myImageUrl/the compose button already pull from authStore
 * elsewhere), so addComment can show it immediately instead of waiting on
 * the server's own profile join. Mirrors commentStore's own
 * buildOfflineComment (Gist's equivalent) almost exactly — comment_id gets
 * the same "offline-" prefix convention so anything that already guards
 * against acting on a not-yet-synced comment (e.g. reacting) just works
 * here too, unchanged. */
function buildOptimisticSpotComment(spotId: string, text: string, tempId: string, extra: Partial<SpotComment> = {}): SpotComment {
  const { avitag, profiles } = useAuthStore.getState();
  const myProfile = profiles.find((p) => p.avitag === avitag);
  return {
    comment_id: `offline-${tempId}`,
    spot_id: spotId,
    avitag: avitag ?? "",
    text,
    commented_at: new Date().toISOString(),
    first_name: (myProfile?.first_name as string | undefined) ?? null,
    last_name: (myProfile?.last_name as string | undefined) ?? null,
    campus_tag: (myProfile?.campus_tag as string | undefined) ?? null,
    major_tag: (myProfile?.major_tag as string | undefined) ?? null,
    image_url: (myProfile?.image_url as string | undefined) ?? null,
    reactions_count: 0,
    my_reaction: null,
    ...extra,
  };
}

// node-postgres returns COUNT(*)::BIGINT as a string (BIGINT overflows JS
// number precision, so pg never silently coerces it) — every count field
// below needs an explicit Number() or it renders as "0" the moment it's
// used in arithmetic (e.g. `count + 1` on an optimistic bump becomes
// string concatenation: "3" + 1 === "31").
function normalizeSpot(raw: Spot): Spot {
  return {
    ...raw,
    reactions_count: Number(raw.reactions_count ?? 0),
    comments_count: Number(raw.comments_count ?? 0),
    views_count: Number(raw.views_count ?? 0),
    shares_count: Number(raw.shares_count ?? 0),
  };
}

// Guards fetchFeed() against a slow, stale response clobbering newer local
// state — confirmed live: the initial feed fetch can take ~2s on a cold
// dev-server route compile, which is easily slower than opening the
// compose sheet, picking a file, and posting. Without this, that slow
// response's plain `set({ spots: data })` REPLACES the array wholesale
// once it finally resolves, silently erasing a spot postSpot()/
// prependSpot() had already added in the meantime. Bumped on every
// fetchFeed() call; a response only gets applied if it's still the most
// recently ISSUED request when it resolves — the same "ignore stale async
// responses" pattern any fetch-race bug needs, not specific to posting.
let feedFetchSeq = 0;

// Serializes toggleLike()'s network calls per spot — without this, tapping
// like/unlike twice in quick succession (well within one round trip) fires
// a POST and a DELETE concurrently with no guaranteed resolution order,
// which can leave the server in the OPPOSITE state from the user's actual
// last tap. Each call chains onto the previous one for the same spot_id,
// so the requests always reach the server in tap order, while the
// optimistic UI update below still happens synchronously on every tap —
// nothing about the visible responsiveness changes, only the network
// ordering underneath it.
const likeRequestChains: Record<string, Promise<void>> = {};

// Matches FEED_SNAPSHOT_TTL_MS/PROFILE_SNAPSHOT_TTL_MS — same "how stale is
// tolerable" window the other two tabs already use. Unlike those, `spots`
// itself already lives in this global store and survives a tab switch on
// its own (Zustand state isn't tied to VideoFeedContent's mount lifecycle);
// the only thing missing was a way to tell "is what's already here still
// good enough" from "empty because we've never fetched" — that's this
// timestamp's whole job. See isSpotFeedFresh below and its call site in
// VideoFeedContent's mount effect.
export const SPOT_FEED_TTL_MS = 5 * 60 * 1000;

/** Whether the global feed already sitting in this store is still within
 * SPOT_FEED_TTL_MS — a stale or never-fetched feed reads exactly like "not
 * fresh" to every caller, same as getFreshFeedSnapshot/
 * getFreshProfileSnapshot's own contract. Plain function, not a hook — read
 * once at mount/decision time (VideoFeedContent's mount effect,
 * video/loading.tsx's bypass check), not subscribed to. */
export function isSpotFeedFresh(): boolean {
  const { lastFetchedAt } = useSpotStore.getState();
  if (lastFetchedAt === null) return false;
  return Date.now() - lastFetchedAt <= SPOT_FEED_TTL_MS;
}

/** GIF / sticker / voice / chip / big emoji details sent along with a spot comment. */
export interface SpotCommentExtra {
  kind?: string;
  payload?: Record<string, unknown>;
}

const extraOf = (e?: SpotCommentExtra) => ({
  ...(e?.kind && e.kind !== "text" ? { kind: e.kind as SpotComment["kind"] } : {}),
  ...(e?.payload ? { payload: e.payload } : {}),
});

interface SpotState {
  spots: Spot[];
  loading: boolean;
  /** Set on every successful fetchFeed() completion; null until the first
   * one ever resolves. See isSpotFeedFresh. */
  lastFetchedAt: number | null;
  loadingMore: boolean;
  exhausted: boolean;
  error: string | null;
  commentsBySpot: Record<string, SpotComment[]>;
  commentsLoadingBySpot: Record<string, boolean>;
  /** Set only on a genuine fetch failure — deliberately NOT cleared just
   * because a retry is in flight, so the retry UI stays up until it
   * actually succeeds (mirrors commentStore's own errorByGist). */
  commentsErrorBySpot: Record<string, string | undefined>;
  /** Replies under each top-level spot comment (any depth), flat + oldest-first, keyed by the top-level comment's id. */
  repliesByRoot: Record<string, SpotComment[]>;
  threadLoading: Record<string, boolean>;
  threadError: Record<string, boolean>;
  loadThread: (rootId: string, opts?: { force?: boolean }) => Promise<void>;

  // A single profile's own Spots — the grid on ProfileView's Spot tab, and
  // the scoped feed a tap into that grid opens (see VideoFeedContent's own
  // "profile mode": scrolling from a grid tap moves through THIS user's
  // other Spots, not the global feed). Kept entirely separate from `spots`
  // above (the global feed) rather than reusing it — the two are genuinely
  // different lists with different pagination cursors, and conflating them
  // would mean a profile visit silently overwrites whatever the global feed
  // had loaded (or vice versa).
  userSpots: Spot[];
  /** Which avitag userSpots currently reflects — a fresh fetchUserSpots()
   * call for a DIFFERENT avitag replaces the list outright rather than
   * appending, so switching from one profile's grid to another's never
   * shows a mix of both. */
  userSpotsAvitag: string | null;
  userSpotsTotal: number;
  userSpotsLoading: boolean;
  userSpotsLoadingMore: boolean;
  userSpotsExhausted: boolean;
  userSpotsError: string | null;

  fetchFeed: () => Promise<void>;
  loadMore: () => Promise<void>;
  fetchUserSpots: (avitag: string) => Promise<void>;
  loadMoreUserSpots: (avitag: string) => Promise<void>;
  /** A single spot by id, regardless of feed membership — used to fill in a
   * deep link (`/spot?spot=...`) to a clip that isn't on whichever list's
   * first page happened to load. Returns null on any failure (not found,
   * not visible to this viewer, network error) — callers just skip the
   * deep-link jump rather than surfacing an error for what's a best-effort
   * convenience, not the primary load path. */
  fetchSpotById: (spotId: string) => Promise<Spot | null>;
  toggleLike: (spotId: string) => Promise<void>;
  fetchComments: (spotId: string) => Promise<void>;
  /** `parent` makes it a reply to that comment (any depth). */
  addComment: (spotId: string, text: string, parent?: SpotComment | null, extra?: SpotCommentExtra) => Promise<string | undefined>;
  /** The spot's author pins (or unpins) a top-level comment. One pin per spot. */
  setSpotCommentPinned: (spotId: string, commentId: string, pinned: boolean) => Promise<void>;
  /** Single tap-to-like on a Spot comment — same "always 'LOVE', never a
   * toggle-between-types picker" shape commentStore's own reactComment
   * uses for Gist comments, against the exact same generic /reactions
   * endpoint (entity_type: 'COMMENT'). unreactSpotComment is the toggle-off. */
  reactSpotComment: (spotId: string, commentId: string, opts?: { asAuthor?: boolean }) => Promise<void>;
  unreactSpotComment: (spotId: string, commentId: string, opts?: { asAuthor?: boolean }) => Promise<void>;
  /** Own-comment or admin delete — same DELETE /spot-comments/:id endpoint
   * either way (the backend branches on role), matching Gist's own
   * commentStore.remove(): waits for the request to succeed before dropping
   * the row (no optimistic removal to revert), rethrows on failure so the
   * caller's confirm modal knows to stay open and show the error. */
  removeSpotComment: (spotId: string, commentId: string) => Promise<void>;
  share: (spotId: string, platform?: string) => Promise<void>;
  report: (spotId: string, reason?: string) => Promise<void>;
  /** Owner self-delete — DELETE /spots/:id, same real hard delete + server-
   * side Cloudinary cleanup as Gist's own remove(). No optimistic removal
   * to revert: waits for the request to succeed, then drops the row, same
   * as removeSpotComment. */
  removeSpot: (spotId: string) => Promise<void>;
  recordView: (spotId: string) => void;
  postSpot: (
    file: Blob,
    filename: string,
    caption: string,
    onProgress?: (percent: number) => void,
    trim?: { start: number; end: number },
  ) => Promise<Spot>;
  prependSpot: (spot: Spot) => void;
  /** Plain "insert at the front if not already there" — unlike prependSpot,
   * this never bumps feedFetchSeq. It exists purely to splice a deep-linked
   * spot into an already-loaded list; prependSpot's seq-bump is specifically
   * for invalidating an in-flight fetchFeed() a brand-new post just made
   * stale, which doesn't apply here and would otherwise silently drop the
   * real feed/profile-list fetch running alongside a deep link. */
  insertSpotIfMissing: (spot: Spot) => void;
  insertUserSpotIfMissing: (spot: Spot) => void;
}

/** Applies `fn` to one spot comment wherever it lives (top-level list or any loaded reply thread). */
function mapSpotCommentEverywhere(
  s: { commentsBySpot: Record<string, SpotComment[]>; repliesByRoot: Record<string, SpotComment[]> },
  spotId: string,
  commentId: string,
  fn: (c: SpotComment) => SpotComment,
) {
  const apply = (l: SpotComment[]) => (l.some((c) => c.comment_id === commentId) ? l.map((c) => (c.comment_id === commentId ? fn(c) : c)) : l);
  return {
    commentsBySpot: { ...s.commentsBySpot, [spotId]: apply(s.commentsBySpot[spotId] ?? []) },
    repliesByRoot: Object.fromEntries(Object.entries(s.repliesByRoot).map(([k, l]) => [k, apply(l)])),
  };
}

export const useSpotStore = create<SpotState>((set, get) => ({
  spots: [],
  // Starts true, not false — VideoFeedContent always calls fetchFeed() on
  // mount, so a fetch is genuinely about to happen the instant anything
  // reads this. Starting false left a real gap: the store's very first
  // render (before that mount effect had even run) showed loading=false
  // with an empty spots array, which VideoFeedContent's own "confirmed
  // empty" check couldn't tell apart from a real empty feed — the whole
  // reason "No Spots yet" used to flash before the actual fetch ever
  // started.
  loading: true,
  lastFetchedAt: null,
  loadingMore: false,
  exhausted: false,
  error: null,
  commentsBySpot: {},
  commentsLoadingBySpot: {},
  commentsErrorBySpot: {},
  repliesByRoot: {},
  threadLoading: {},
  threadError: {},

  userSpots: [],
  userSpotsAvitag: null,
  userSpotsTotal: 0,
  userSpotsLoading: false,
  userSpotsLoadingMore: false,
  userSpotsExhausted: false,
  userSpotsError: null,

  fetchFeed: async () => {
    const seq = ++feedFetchSeq;
    set({ loading: true, error: null });
    try {
      const res = await api.get<ApiEnvelope<Spot[]>>("/spots", { params: { limit: 10 } });
      if (seq !== feedFetchSeq) return; // a newer fetchFeed() call superseded this one — drop it
      const data = (res.data?.data ?? []).map(normalizeSpot);
      set({ spots: data, loading: false, exhausted: data.length === 0, lastFetchedAt: Date.now() });
    } catch (err) {
      if (seq !== feedFetchSeq) return;
      set({ loading: false, error: apiErrorMessage(err, "Couldn't load Spot") });
    }
  },

  loadMore: async () => {
    const { spots, loadingMore, exhausted } = get();
    if (loadingMore || exhausted) return;
    const cursor = spots[spots.length - 1]?._feed_cursor;
    if (!cursor) {
      set({ exhausted: true });
      return;
    }
    set({ loadingMore: true });
    try {
      const res = await api.get<ApiEnvelope<Spot[]>>("/spots", { params: { cursor, limit: 10 } });
      const data = (res.data?.data ?? []).map(normalizeSpot);
      set((s) => ({
        spots: [...s.spots, ...data],
        loadingMore: false,
        exhausted: data.length === 0,
      }));
    } catch {
      // A failed page-2+ fetch just leaves the sentinel in place to retry
      // on the next intersection — no need to surface a hard error for a
      // background pagination fetch the way the initial load does.
      set({ loadingMore: false });
    }
  },

  fetchUserSpots: async (avitag) => {
    set({ userSpots: [], userSpotsAvitag: avitag, userSpotsLoading: true, userSpotsExhausted: false, userSpotsError: null });
    try {
      // limit: 50 (the backend's own cap) — generous enough that a grid tap
      // almost always lands within the first page, so the common case never
      // needs the fetchSpotById fallback below at all.
      const res = await api.get<ApiEnvelope<Spot[]> & { total?: number }>(`/spots/user/${encodeURIComponent(avitag)}`, {
        params: { limit: 50 },
      });
      if (get().userSpotsAvitag !== avitag) return; // a newer call for a different avitag superseded this one
      const data = (res.data?.data ?? []).map(normalizeSpot);
      set({
        userSpots: data,
        userSpotsTotal: res.data?.total ?? data.length,
        userSpotsLoading: false,
        userSpotsExhausted: data.length === 0,
      });
    } catch (err) {
      if (get().userSpotsAvitag !== avitag) return;
      set({ userSpotsLoading: false, userSpotsError: apiErrorMessage(err, "Couldn't load Spots") });
    }
  },

  loadMoreUserSpots: async (avitag) => {
    const { userSpots, userSpotsAvitag, userSpotsLoadingMore, userSpotsExhausted } = get();
    if (userSpotsAvitag !== avitag || userSpotsLoadingMore || userSpotsExhausted) return;
    const cursor = userSpots[userSpots.length - 1]?.spot_id;
    if (!cursor) {
      set({ userSpotsExhausted: true });
      return;
    }
    set({ userSpotsLoadingMore: true });
    try {
      const res = await api.get<ApiEnvelope<Spot[]>>(`/spots/user/${encodeURIComponent(avitag)}`, {
        params: { cursor, limit: 50 },
      });
      if (get().userSpotsAvitag !== avitag) return;
      const data = (res.data?.data ?? []).map(normalizeSpot);
      set((s) => ({
        userSpots: [...s.userSpots, ...data],
        userSpotsLoadingMore: false,
        userSpotsExhausted: data.length === 0,
      }));
    } catch {
      if (get().userSpotsAvitag !== avitag) return;
      set({ userSpotsLoadingMore: false });
    }
  },

  fetchSpotById: async (spotId) => {
    try {
      const res = await api.get<ApiEnvelope<Spot>>(`/spots/${encodeURIComponent(spotId)}`);
      const spot = res.data?.data;
      return spot ? normalizeSpot(spot) : null;
    } catch {
      return null;
    }
  },

  insertSpotIfMissing: (spot) => {
    set((s) => (s.spots.some((sp) => sp.spot_id === spot.spot_id) ? s : { spots: [spot, ...s.spots] }));
  },

  insertUserSpotIfMissing: (spot) => {
    set((s) => (s.userSpots.some((sp) => sp.spot_id === spot.spot_id) ? s : { userSpots: [spot, ...s.userSpots] }));
  },

  toggleLike: async (spotId) => {
    const spot = get().spots.find((s) => s.spot_id === spotId);
    if (!spot) return;
    const wasLiked = spot.my_reaction === "LIKE";
    // Optimistic — flips instantly, before the network call resolves, same
    // pattern gistStore's own react()/unreact() use.
    set((s) => ({
      spots: s.spots.map((sp) =>
        sp.spot_id === spotId
          ? {
              ...sp,
              my_reaction: wasLiked ? null : "LIKE",
              reactions_count: Math.max(0, sp.reactions_count + (wasLiked ? -1 : 1)),
            }
          : sp,
      ),
    }));

    const run = async () => {
      try {
        if (wasLiked) {
          await api.delete(`/reactions/entity/SPOT/${encodeURIComponent(spotId)}`);
        } else {
          await api.post("/reactions", { entity_type: "SPOT", entity_id: spotId, type: "LIKE" });
        }
      } catch {
        // Revert on failure — undoes exactly THIS call's own delta, not a
        // reset to some earlier snapshot. A snapshot-based revert would
        // clobber whatever a subsequent (already-resolved or still
        // in-flight) tap had since done to the same spot; this composes
        // correctly no matter how many taps landed in between.
        set((s) => ({
          spots: s.spots.map((sp) =>
            sp.spot_id === spotId
              ? {
                  ...sp,
                  my_reaction: wasLiked ? "LIKE" : null,
                  reactions_count: Math.max(0, sp.reactions_count + (wasLiked ? 1 : -1)),
                }
              : sp,
          ),
        }));
      }
    };

    const previous = likeRequestChains[spotId] ?? Promise.resolve();
    const chained = previous.then(run);
    likeRequestChains[spotId] = chained;
    await chained;
  },

  fetchComments: async (spotId) => {
    set((s) => ({ commentsLoadingBySpot: { ...s.commentsLoadingBySpot, [spotId]: true } }));
    try {
      const res = await api.get<ApiEnvelope<SpotComment[]>>(`/spot-comments/spot/${encodeURIComponent(spotId)}`);
      const data = res.data?.data ?? [];
      set((s) => ({
        // Written even when data is an empty array — that's what makes
        // `spotId in commentsBySpot` a reliable "genuinely fetched, zero
        // comments" signal for the UI, distinct from "hasn't loaded yet".
        commentsBySpot: { ...s.commentsBySpot, [spotId]: data },
        commentsLoadingBySpot: { ...s.commentsLoadingBySpot, [spotId]: false },
        commentsErrorBySpot: { ...s.commentsErrorBySpot, [spotId]: undefined },
      }));
    } catch (err) {
      set((s) => ({
        commentsLoadingBySpot: { ...s.commentsLoadingBySpot, [spotId]: false },
        commentsErrorBySpot: { ...s.commentsErrorBySpot, [spotId]: apiErrorMessage(err, "Couldn't load comments") },
      }));
    }
  },

  loadThread: async (rootId, opts = {}) => {
    if (!opts.force && (get().repliesByRoot[rootId] || get().threadLoading[rootId])) return;
    set((st) => ({
      threadLoading: { ...st.threadLoading, [rootId]: true },
      threadError: { ...st.threadError, [rootId]: false },
    }));
    try {
      const res = await api.get<ApiEnvelope<SpotComment[]>>(`/spot-comments/thread/${encodeURIComponent(rootId)}`);
      set((st) => ({
        repliesByRoot: { ...st.repliesByRoot, [rootId]: res.data?.data ?? [] },
        threadLoading: { ...st.threadLoading, [rootId]: false },
      }));
    } catch {
      set((st) => ({
        threadLoading: { ...st.threadLoading, [rootId]: false },
        threadError: { ...st.threadError, [rootId]: true },
      }));
    }
  },

  addComment: async (spotId, text, parent, extra) => {
    if (parent) {
      // A reply — shown straight away inside its thread, undone on failure.
      if (parent.comment_id.startsWith("offline-")) throw new Error("Still sending that comment — reply once it has synced.");
      const rootId = parent.root_comment_id ?? parent.comment_id;
      const depth = (parent.depth ?? 0) + 1;
      const loaded = !!get().repliesByRoot[rootId];
      const optimisticReply = buildOptimisticSpotComment(spotId, text, crypto.randomUUID(), {
        parent_comment_id: parent.comment_id,
        root_comment_id: rootId,
        depth,
        ...extraOf(extra),
      });
      set((s) => ({
        spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, comments_count: sp.comments_count + 1 } : sp)),
        repliesByRoot: loaded ? { ...s.repliesByRoot, [rootId]: [...s.repliesByRoot[rootId], optimisticReply] } : s.repliesByRoot,
      }));
      try {
        const res = await api.post<ApiEnvelope<SpotComment>>("/spot-comments", {
          spot_id: spotId,
          text,
          parent_comment_id: parent.comment_id,
          ...(extra?.kind && extra.kind !== "text" ? { kind: extra.kind } : {}),
          ...(extra?.payload ? { payload: extra.payload } : {}),
        });
        const created = res.data?.data;
        set((s) => ({
          repliesByRoot: s.repliesByRoot[rootId]
            ? {
                ...s.repliesByRoot,
                [rootId]: s.repliesByRoot[rootId].map((c) => (c.comment_id === optimisticReply.comment_id ? (created ?? c) : c)),
              }
            : s.repliesByRoot,
          commentsBySpot: s.repliesByRoot[rootId]
            ? s.commentsBySpot
            : {
                ...s.commentsBySpot,
                [spotId]: (s.commentsBySpot[spotId] ?? []).map((c) =>
                  c.comment_id === rootId ? { ...c, reply_count: (c.reply_count ?? 0) + 1 } : c,
                ),
              },
        }));
        // The thread's own fetch may have started before this reply existed; ask again.
        if (get().threadLoading[rootId]) void get().loadThread(rootId, { force: true });
        return created?.comment_id;
      } catch (err) {
        set((s) => ({
          spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, comments_count: Math.max(0, sp.comments_count - 1) } : sp)),
          repliesByRoot: s.repliesByRoot[rootId]
            ? { ...s.repliesByRoot, [rootId]: s.repliesByRoot[rootId].filter((c) => c.comment_id !== optimisticReply.comment_id) }
            : s.repliesByRoot,
        }));
        throw new Error(apiErrorMessage(err, "Couldn't post your reply"));
      }
    }
    // Optimistic now, not just the count — buildOptimisticSpotComment pulls
    // the same first_name/campus_tag/major_tag/image_url the server's own
    // profile join would have returned from authStore instead, which is
    // already sitting in memory client-side, so there's nothing left to
    // actually wait on before showing it.
    const tempId = crypto.randomUUID();
    const optimistic = buildOptimisticSpotComment(spotId, text, tempId, extraOf(extra));
    set((s) => ({
      spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, comments_count: sp.comments_count + 1 } : sp)),
      commentsBySpot: { ...s.commentsBySpot, [spotId]: [optimistic, ...(s.commentsBySpot[spotId] ?? [])] },
    }));
    try {
      const res = await api.post<ApiEnvelope<SpotComment>>("/spot-comments", {
        spot_id: spotId,
        text,
        ...(extra?.kind && extra.kind !== "text" ? { kind: extra.kind } : {}),
        ...(extra?.payload ? { payload: extra.payload } : {}),
      });
      const created = res.data?.data;
      set((s) => ({
        commentsBySpot: {
          ...s.commentsBySpot,
          [spotId]: (s.commentsBySpot[spotId] ?? []).map((c) =>
            c.comment_id === optimistic.comment_id ? (created ?? c) : c,
          ),
        },
      }));
      return created?.comment_id;
    } catch (err) {
      // Roll back both the count and the placeholder — same "undo exactly
      // this call's own change" reasoning every other optimistic action
      // here already follows.
      set((s) => ({
        spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, comments_count: Math.max(0, sp.comments_count - 1) } : sp)),
        commentsBySpot: {
          ...s.commentsBySpot,
          [spotId]: (s.commentsBySpot[spotId] ?? []).filter((c) => c.comment_id !== optimistic.comment_id),
        },
      }));
      throw new Error(apiErrorMessage(err, "Couldn't post your comment"));
    }
  },

  // Optimistic, same as every other Spot action here — flips locally before
  // the request resolves. reactSpotComment/unreactSpotComment intentionally
  // don't chain requests per-comment the way toggleLike does for a whole
  // Spot (likeRequestChains) — a double-tap race on a single comment's own
  // reaction is a much lower-stakes/lower-frequency thing to get slightly
  // out of order than a Spot's own like count.
  reactSpotComment: async (spotId, commentId, opts) => {
    set((s) =>
      mapSpotCommentEverywhere(s, spotId, commentId, (c) => ({
        ...c,
        ...(opts?.asAuthor ? { author_liked: true } : {}),
        my_reaction: "LOVE",
        reactions_count: c.reactions_count + (c.my_reaction ? 0 : 1),
      })),
    );
    try {
      await api.post("/reactions", { entity_type: "COMMENT", entity_id: commentId, type: "LOVE" });
    } catch {
      // Revert — same "undo exactly this call's own delta" reasoning
      // toggleLike's own catch block already follows.
      set((s) =>
        mapSpotCommentEverywhere(s, spotId, commentId, (c) => ({
          ...c,
          my_reaction: null,
          reactions_count: Math.max(0, c.reactions_count - 1),
        })),
      );
    }
  },

  unreactSpotComment: async (spotId, commentId, opts) => {
    set((s) =>
      mapSpotCommentEverywhere(s, spotId, commentId, (c) => ({
        ...c,
        ...(opts?.asAuthor ? { author_liked: false } : {}),
        my_reaction: null,
        reactions_count: Math.max(0, c.reactions_count - (c.my_reaction ? 1 : 0)),
      })),
    );
    try {
      await api.delete(`/reactions/entity/COMMENT/${encodeURIComponent(commentId)}`);
    } catch {
      set((s) =>
        mapSpotCommentEverywhere(s, spotId, commentId, (c) => ({
          ...c,
          my_reaction: "LOVE",
          reactions_count: c.reactions_count + 1,
        })),
      );
    }
  },

  setSpotCommentPinned: async (spotId, commentId, pinned) => {
    const before = get().commentsBySpot[spotId];
    const apply = (list: SpotComment[]) => {
      const marked = list.map((c) => ({ ...c, pinned: pinned && c.comment_id === commentId }));
      return pinned ? [...marked.filter((c) => c.pinned), ...marked.filter((c) => !c.pinned)] : marked;
    };
    set((s) => ({ commentsBySpot: { ...s.commentsBySpot, [spotId]: apply(s.commentsBySpot[spotId] ?? []) } }));
    try {
      if (pinned) await api.put(`/spot-comments/${encodeURIComponent(commentId)}/pin`);
      else await api.delete(`/spot-comments/${encodeURIComponent(commentId)}/pin`);
    } catch (err) {
      if (before) set((s) => ({ commentsBySpot: { ...s.commentsBySpot, [spotId]: before } }));
      throw new Error(apiErrorMessage(err, "Couldn't pin that comment"));
    }
  },

  removeSpotComment: async (spotId, commentId) => {
    // Optimistic. A top-level comment takes its whole thread with it; a
    // reply takes everything under it. Snapshots let a failure put it all back.
    const before = get();
    const topList = before.commentsBySpot[spotId] ?? [];
    const topIdx = topList.findIndex((c) => c.comment_id === commentId);
    let goneCount = 1;
    let restore: () => void = () => {};
    if (topIdx !== -1) {
      const item = topList[topIdx];
      const thread = before.repliesByRoot[commentId];
      goneCount = 1 + (thread ? thread.length : (item.reply_count ?? 0));
      set((s) => {
        const repliesByRoot = { ...s.repliesByRoot };
        delete repliesByRoot[commentId];
        return {
          commentsBySpot: { ...s.commentsBySpot, [spotId]: (s.commentsBySpot[spotId] ?? []).filter((c) => c.comment_id !== commentId) },
          repliesByRoot,
        };
      });
      restore = () =>
        set((s) => {
          const list = s.commentsBySpot[spotId] ?? [];
          return {
            commentsBySpot: { ...s.commentsBySpot, [spotId]: [...list.slice(0, topIdx), item, ...list.slice(topIdx)] },
            repliesByRoot: thread ? { ...s.repliesByRoot, [commentId]: thread } : s.repliesByRoot,
          };
        });
    } else {
      const found = Object.entries(before.repliesByRoot).find(([, l]) => l.some((c) => c.comment_id === commentId));
      if (found) {
        const [rootId, list] = found;
        const gone = new Set<string>([commentId]);
        for (const c of list) if (c.parent_comment_id && gone.has(c.parent_comment_id)) gone.add(c.comment_id);
        goneCount = gone.size;
        set((s) => ({
          repliesByRoot: { ...s.repliesByRoot, [rootId]: (s.repliesByRoot[rootId] ?? []).filter((c) => !gone.has(c.comment_id)) },
        }));
        restore = () => set((s) => ({ repliesByRoot: { ...s.repliesByRoot, [rootId]: list } }));
      }
    }
    // Mirrors the bump addComment gives this same counter on the way in.
    set((s) => ({
      spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, comments_count: Math.max(0, sp.comments_count - goneCount) } : sp)),
    }));
    try {
      await api.delete(`/spot-comments/${encodeURIComponent(commentId)}`);
    } catch (err) {
      restore();
      set((s) => ({
        spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, comments_count: sp.comments_count + goneCount } : sp)),
      }));
      throw new Error(apiErrorMessage(err, "Failed to delete comment"));
    }
  },

  share: async (spotId, platform) => {
    set((s) => ({
      spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, shares_count: sp.shares_count + 1 } : sp)),
    }));
    try {
      await api.post(`/spots/${encodeURIComponent(spotId)}/share`, platform ? { platform } : {});
    } catch {
      /* a failed share-log doesn't need to roll back the optimistic count or surface an error — the share itself already happened on the user's device */
    }
  },

  removeSpot: async (spotId) => {
    // Optimistic — both `spots` (global feed) and `userSpots` (profile
    // grid) ARE what VideoFeedContent/ProfileSpotGrid actually render
    // (unlike Gist's own `items`, which neither the feed nor a profile
    // page reads from directly), so removing it here immediately is
    // enough on its own — no separate parent-list callback needed.
    // Captured before removing so a failure can restore it at its exact
    // original position rather than just at the front.
    let removedFromSpots: { item: Spot; index: number } | undefined;
    let removedFromUserSpots: { item: Spot; index: number } | undefined;
    set((s) => {
      const spotsIdx = s.spots.findIndex((sp) => sp.spot_id === spotId);
      if (spotsIdx !== -1) removedFromSpots = { item: s.spots[spotsIdx], index: spotsIdx };
      const userSpotsIdx = s.userSpots.findIndex((sp) => sp.spot_id === spotId);
      if (userSpotsIdx !== -1) removedFromUserSpots = { item: s.userSpots[userSpotsIdx], index: userSpotsIdx };
      return {
        spots: s.spots.filter((sp) => sp.spot_id !== spotId),
        userSpots: s.userSpots.filter((sp) => sp.spot_id !== spotId),
        userSpotsTotal: removedFromUserSpots ? Math.max(0, s.userSpotsTotal - 1) : s.userSpotsTotal,
      };
    });
    try {
      await api.delete(`/spots/${encodeURIComponent(spotId)}`);
      notifySpotActionSucceeded("deleted");
    } catch (err) {
      // Roll back — re-insert into whichever list(s) it actually came out
      // of, at its original position.
      set((s) => {
        const spots = removedFromSpots
          ? [...s.spots.slice(0, removedFromSpots.index), removedFromSpots.item, ...s.spots.slice(removedFromSpots.index)]
          : s.spots;
        const userSpots = removedFromUserSpots
          ? [
              ...s.userSpots.slice(0, removedFromUserSpots.index),
              removedFromUserSpots.item,
              ...s.userSpots.slice(removedFromUserSpots.index),
            ]
          : s.userSpots;
        return {
          spots,
          userSpots,
          userSpotsTotal: removedFromUserSpots ? s.userSpotsTotal + 1 : s.userSpotsTotal,
        };
      });
      throw new Error(apiErrorMessage(err, "Failed to delete this Spot"));
    }
  },

  report: async (spotId, reason) => {
    set((s) => ({
      spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, my_report: true } : sp)),
    }));
    try {
      await api.post(`/spots/${encodeURIComponent(spotId)}/report`, reason ? { reason } : {});
      notifySpotActionSucceeded("reported");
    } catch (err) {
      set((s) => ({
        spots: s.spots.map((sp) => (sp.spot_id === spotId ? { ...sp, my_report: false } : sp)),
      }));
      throw new Error(apiErrorMessage(err, "Couldn't report this — please try again"));
    }
  },

  // Fire-and-forget, no optimistic UI to manage — a view has nothing
  // visible on screen to reflect (see spot.repo.ts's own doc: "fetched" and
  // "actually played" are deliberately different events).
  recordView: (spotId) => {
    void api.post(`/spots/${encodeURIComponent(spotId)}/view`).catch(() => {});
  },

  prependSpot: (spot) => {
    // Invalidates any still-in-flight fetchFeed() started before this —
    // once the user has posted something new, a slow GET snapshot from
    // before that post exists is stale and must not overwrite this.
    feedFetchSeq++;
    set((s) => ({ spots: [normalizeSpot(spot), ...s.spots] }));
  },

  postSpot: async (file, filename, caption, onProgress, trim) => {
    let spotId: string;
    try {
      const res = await api.post<ApiEnvelope<{ spot_id: string }>>("/spots/draft");
      const id = res.data?.data?.spot_id;
      if (!id) throw new Error("No spot_id returned");
      spotId = id;
    } catch (err) {
      throw new SpotUploadError("draft", apiErrorMessage(err, "Couldn't start posting"));
    }

    let sig: MediaUploadSignature;
    try {
      const res = await api.get<ApiEnvelope<MediaUploadSignature>>(`/spots/${encodeURIComponent(spotId)}/media/signature`);
      if (!res.data?.data) throw new Error("No signature returned");
      sig = res.data.data;
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        throw new SpotUploadError("signature", "Too many uploads at once — wait a few seconds and try again.");
      }
      throw new SpotUploadError("signature", apiErrorMessage(err, "Couldn't start the upload"));
    }

    let result: MediaUploadResult;
    let poster: Awaited<ReturnType<typeof uploadMediaWithPoster>>["poster"];
    try {
      // `trim` is only still set when the clip was NOT cut on this device — the
      // thumbnail then has to come from where the trimmed clip will start.
      ({ result, poster } = await uploadMediaWithPoster(file, filename, sig, onProgress, trim?.start ?? 0));
    } catch (err) {
      throw new SpotUploadError("upload", err instanceof Error ? err.message : "Upload failed");
    }

    try {
      const res = await api.post<ApiEnvelope<Spot>>(`/spots/${encodeURIComponent(spotId)}/finalize`, {
        media_url: result.secure_url,
        public_id: result.public_id,
        resource_type: result.resource_type,
        bytes: result.bytes,
        duration: result.duration,
        width: result.width,
        height: result.height,
        caption: caption.trim() || undefined,
        ...poster,
        // The uploaded bytes are always the untrimmed clip — trim is a
        // delivery-time Cloudinary transform the backend applies to the
        // stored media_url, never a second re-encoded upload.
        ...(trim ? { trim_start: trim.start, trim_end: trim.end } : {}),
      });
      const finalized = res.data?.data;
      if (!finalized) throw new Error("No spot returned");
      notifySpotActionSucceeded("posted");
      return normalizeSpot(finalized);
    } catch (err) {
      throw new SpotUploadError("finalize", apiErrorMessage(err, "Couldn't save the upload"));
    }
  },
}));
