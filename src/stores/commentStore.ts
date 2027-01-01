import { create } from "zustand";
import { api, apiGet, apiErrorMessage, type ApiEnvelope } from "@/lib/api";
import { wsClient } from "@/lib/ws";
import { enqueue, getQueuedActions } from "@/lib/offlineQueue";
import { useAuthStore } from "@/stores/authStore";
import type { Comment, ReactionType } from "@/types";

const COMMENTS_PAGE_SIZE = 20; // matches the backend's own default page size

/** Builds the same optimistic placeholder shape whether it's coming from
 *  create()'s own offline branch (a comment you're posting right now) or
 *  the pending-comment overlay below (rebuilding one after a reload found
 *  it still sitting in the offline queue) — same fields, same look. `idKey`
 *  is whatever makes this call's id stable: create() uses a fresh
 *  crypto.randomUUID() since it's a genuinely new comment; the overlay
 *  uses the queued action's own id so re-running the overlay (e.g. a pull-
 *  to-refresh while still offline) produces the exact same comment_id
 *  instead of a new one each time. */
function buildOfflineComment(
  gistId: string,
  text: string,
  idKey: string,
  createdAtMs: number,
  extra: Partial<Comment> = {},
): Comment {
  const { avitag: myAvitag, profiles } = useAuthStore.getState();
  const myProfile = profiles.find((p) => p.avitag === myAvitag);
  return {
    comment_id: `offline-${idKey}`,
    gist_id: gistId,
    text,
    avitag: myAvitag ?? undefined,
    // The moment it was actually queued, not "now" — see gistStore's
    // buildOfflineGist for the identical reasoning. Without this, a
    // comment reconstructed after a reload well after the fact would show
    // as posted "just now" instead of however long ago it really was.
    commented_at: new Date(createdAtMs).toISOString(),
    reactions_count: 0,
    my_reaction: null,
    first_name: (myProfile?.first_name as string | undefined) ?? null,
    last_name: (myProfile?.last_name as string | undefined) ?? null,
    campus_tag: (myProfile?.campus_tag as string | undefined) ?? null,
    major_tag: (myProfile?.major_tag as string | undefined) ?? null,
    level: (myProfile?.level as number | undefined) ?? null,
    image_url: (myProfile?.image_url as string | undefined) ?? null,
    ...extra,
  };
}

/** The "lively" parts of a comment (GIF / sticker / voice / chip / big emoji) — left out for plain text. */
function livelyOf(p: { kind?: string; payload?: Record<string, unknown> | null }): Partial<Comment> {
  return {
    ...(p.kind && p.kind !== "text" ? { kind: p.kind as Comment["kind"] } : {}),
    ...(p.payload ? { payload: p.payload } : {}),
  };
}

/** The top-level comment a reply belongs to (a top-level comment is its own root). */
export function rootIdOf(c: Comment): string {
  return c.root_comment_id ?? c.comment_id;
}

/** Marks one top-level comment pinned (clearing any other pin) and floats it to the top, or just clears it. */
function applyPin(list: Comment[], commentId: string, pinned: boolean): Comment[] {
  const marked = list.map((c) => ({ ...c, pinned: pinned && c.comment_id === commentId }));
  if (!pinned) return marked;
  return [...marked.filter((c) => c.pinned), ...marked.filter((c) => !c.pinned)];
}

/** Applies `fn` to one comment wherever it lives — the top-level list or any
 * loaded reply thread — and returns the state patch plus the old copy (so a
 * failed request can put it back). */
function patchComment(
  s: CommentState,
  gistId: string,
  commentId: string,
  fn: (c: Comment) => Comment,
): { patch: Partial<CommentState>; previous?: Comment } {
  const top = s.itemsByGist[gistId];
  if (top?.some((c) => c.comment_id === commentId)) {
    let previous: Comment | undefined;
    const next = top.map((c) => {
      if (c.comment_id !== commentId) return c;
      previous = c;
      return fn(c);
    });
    return { patch: { itemsByGist: { ...s.itemsByGist, [gistId]: next } }, previous };
  }
  for (const [rootId, list] of Object.entries(s.repliesByRoot)) {
    if (!list.some((c) => c.comment_id === commentId)) continue;
    let previous: Comment | undefined;
    const next = list.map((c) => {
      if (c.comment_id !== commentId) return c;
      previous = c;
      return fn(c);
    });
    return { patch: { repliesByRoot: { ...s.repliesByRoot, [rootId]: next } }, previous };
  }
  return { patch: {} };
}

/** The comment with this id, from either place it can live. */
export function findComment(s: Pick<CommentState, "itemsByGist" | "repliesByRoot">, gistId: string, id: string): Comment | undefined {
  const top = s.itemsByGist[gistId]?.find((c) => c.comment_id === id);
  if (top) return top;
  for (const list of Object.values(s.repliesByRoot)) {
    const hit = list.find((c) => c.comment_id === id);
    if (hit) return hit;
  }
  return undefined;
}

/** Mirrors gistStore's applyPendingReactionOverlay — a comment posted while
 *  offline lives only in the queue (durable) and, until now, component
 *  state (gone on reload). Groups every still-queued create-comment action
 *  by gist_id, newest first per gist to match the real feed's own newest-
 *  first order, so callers can prepend them onto whatever real comments
 *  they already have. */
async function getPendingCommentsByGist(): Promise<Map<string, Comment[]>> {
  const map = new Map<string, Comment[]>();
  try {
    const queued = await getQueuedActions();
    for (const action of queued) {
      if (action.type !== "create-comment") continue;
      const gistId = action.payload.gist_id;
      const text = action.payload.text;
      if (typeof gistId !== "string" || typeof text !== "string") continue;
      // Queued replies belong inside their thread, not the top-level list.
      if (action.payload.parent_comment_id) continue;
      const comment = buildOfflineComment(gistId, text, action.id, action.ts, livelyOf(action.payload as { kind?: string; payload?: Record<string, unknown> }));
      // Queue is oldest-first; unshift so the final per-gist array ends up
      // newest-first, same convention the real /comments/gist endpoint uses.
      const list = map.get(gistId);
      if (list) list.unshift(comment);
      else map.set(gistId, [comment]);
    }
  } catch {
    // IndexedDB unavailable — skip the overlay rather than fail the fetch.
  }
  return map;
}

export /** Still-queued (offline) replies for one thread, rebuilt as placeholders so a
 * reply written offline stays visible after a reload until it syncs. */
async function getPendingRepliesForRoot(rootId: string): Promise<Comment[]> {
  const out: Comment[] = [];
  try {
    for (const action of await getQueuedActions()) {
      if (action.type !== "create-comment") continue;
      const { gist_id, text, parent_comment_id, root_comment_id, depth } = action.payload as Record<string, unknown>;
      if (typeof gist_id !== "string" || typeof text !== "string" || typeof parent_comment_id !== "string") continue;
      if (root_comment_id !== rootId) continue;
      out.push(
        buildOfflineComment(gist_id, text, action.id, action.ts, {
          parent_comment_id,
          root_comment_id: rootId,
          depth: typeof depth === "number" ? depth : 1,
          ...livelyOf(action.payload as { kind?: string; payload?: Record<string, unknown> }),
        }),
      );
    }
  } catch {
    // IndexedDB unavailable — skip the overlay.
  }
  return out;
}

export interface CommentState {
  /** Keyed by gist_id — comments are never thrown away on switching gists,
   * only ever added to, so revisiting a gist you've already viewed this
   * session is instant (no refetch, no skeleton). */
  itemsByGist: Record<string, Comment[]>;
  loadingByGist: Record<string, boolean>;
  loadingMoreByGist: Record<string, boolean>;
  /** False once a gist's most recent page came back short of a full page —
   * i.e. there's genuinely nothing further to fetch. Undefined (not yet
   * known) is treated as "maybe more" until proven otherwise. */
  hasMoreByGist: Record<string, boolean>;
  /** comment_ids that just arrived live over WS (not from your own post) —
   * cleared automatically a couple seconds after arrival. Lets the UI give
   * a brief "this just showed up" highlight distinct from the normal
   * entrance animation every new item gets regardless of source. */
  recentlyLiveIds: Record<string, boolean>;
  /** True for a gist whose most recent comment fetch actually failed
   * (network/backend error) — distinct from simply not-yet-cached (still
   * loading) or genuinely cached-as-empty (no comments exist). The panel
   * needs to tell these apart: showing "nobody don talk yet" for a gist
   * that just failed to load misrepresents a real error as an empty
   * thread. Cleared the moment a fetch for that gist succeeds. */
  errorByGist: Record<string, boolean>;
  /** Every reply under a top-level comment (any depth), flat and oldest-first,
   * keyed by that top-level comment's id. Present = the thread has been
   * fetched; the UI builds the tree from parent_comment_id. */
  repliesByRoot: Record<string, Comment[]>;
  threadLoading: Record<string, boolean>;
  threadError: Record<string, boolean>;
  /** The comment the composer is explicitly replying to, per gist. */
  replyToByGist: Record<string, Comment | null>;
  /** "Continue thread" drill-down: ids of the comments opened, deepest last. */
  drillByGist: Record<string, string[]>;
  loadThread: (rootId: string, opts?: { force?: boolean }) => Promise<void>;
  setReplyTo: (gistId: string, comment: Comment | null) => void;
  drillInto: (gistId: string, commentId: string) => void;
  drillBack: (gistId: string) => void;
  resetThreadUi: (gistId: string) => void;
  error: string | null;
  /** `force` bypasses the cache — used for an explicit refresh, not the
   * normal "switch to this gist" path, which should prefer cached data. */
  listByGist: (
    gistId: string,
    params?: Record<string, unknown>,
    opts?: { force?: boolean },
  ) => Promise<Comment[]>;
  /** One request for the first page of comments across many gists at once —
   * fills the same cache listByGist reads from, so gists prefetched this way
   * need no further fetch when actually visited. */
  prefetchBatch: (gistIds: string[], limit?: number) => Promise<void>;
  /** Fetches the next page beyond whatever's already cached for this gist
   * (cursor = the oldest comment currently loaded) and appends it — for
   * scrolling further down an already-open thread past its first page. */
  loadMoreByGist: (gistId: string) => Promise<void>;
  /** `parent` makes it a reply to that comment (any depth). */
  create: (payload: {
    gist_id: string;
    text: string;
    parent?: Comment | null;
    /** GIF / sticker / voice / chip / big emoji (plain text when left out). */
    kind?: string;
    payload?: Record<string, unknown>;
  }) => Promise<Comment | undefined>;
  /** The gist's author pins (or unpins) a top-level comment. One pin per gist. */
  setPinned: (commentId: string, gistId: string, pinned: boolean) => Promise<void>;
  remove: (commentId: string, gistId: string) => Promise<void>;
  /** Toggle-free — matches gist reactions: picking a type sets/replaces your
   * reaction, it never un-reacts. Optimistic (updates local state before the
   * request resolves) since this is meant to feel instant on tap. */
  reactComment: (commentId: string, gistId: string, type: ReactionType, opts?: { asAuthor?: boolean }) => Promise<void>;
  /** Toggle-off — clears the viewer's own reaction on a comment. */
  unreactComment: (commentId: string, gistId: string, opts?: { asAuthor?: boolean }) => Promise<void>;
}

export const useCommentStore = create<CommentState>((set, get) => ({
  itemsByGist: {},
  loadingByGist: {},
  loadingMoreByGist: {},
  hasMoreByGist: {},
  recentlyLiveIds: {},
  errorByGist: {},
  repliesByRoot: {},
  threadLoading: {},
  threadError: {},
  replyToByGist: {},
  drillByGist: {},
  error: null,

  loadThread: async (rootId, opts = {}) => {
    if (!opts.force && (get().repliesByRoot[rootId] || get().threadLoading[rootId])) return;
    set((st) => ({
      threadLoading: { ...st.threadLoading, [rootId]: true },
      threadError: { ...st.threadError, [rootId]: false },
    }));
    try {
      const real = (await apiGet<Comment[]>(`/comments/thread/${encodeURIComponent(rootId)}`)) ?? [];
      const data = [...real, ...(await getPendingRepliesForRoot(rootId))];
      set((st) => ({
        repliesByRoot: { ...st.repliesByRoot, [rootId]: data },
        threadLoading: { ...st.threadLoading, [rootId]: false },
      }));
    } catch {
      set((st) => ({
        threadLoading: { ...st.threadLoading, [rootId]: false },
        threadError: { ...st.threadError, [rootId]: true },
      }));
    }
  },

  setReplyTo: (gistId, comment) => set((st) => ({ replyToByGist: { ...st.replyToByGist, [gistId]: comment } })),
  drillInto: (gistId, commentId) =>
    set((st) => ({
      drillByGist: { ...st.drillByGist, [gistId]: [...(st.drillByGist[gistId] ?? []), commentId] },
      replyToByGist: { ...st.replyToByGist, [gistId]: null },
    })),
  drillBack: (gistId) =>
    set((st) => ({
      drillByGist: { ...st.drillByGist, [gistId]: (st.drillByGist[gistId] ?? []).slice(0, -1) },
      replyToByGist: { ...st.replyToByGist, [gistId]: null },
    })),
  resetThreadUi: (gistId) =>
    set((st) => ({
      drillByGist: { ...st.drillByGist, [gistId]: [] },
      replyToByGist: { ...st.replyToByGist, [gistId]: null },
    })),

  listByGist: async (gistId, params = {}, opts = {}) => {
    const cached = get().itemsByGist[gistId];
    if (cached && !opts.force) return cached;

    set((s) => ({
      loadingByGist: { ...s.loadingByGist, [gistId]: true },
      errorByGist: { ...s.errorByGist, [gistId]: false },
      error: null,
    }));
    try {
      const data =
        (await apiGet<Comment[]>(`/comments/gist/${encodeURIComponent(gistId)}`, { params })) ?? [];
      // Rebuild any comment still sitting in the offline queue for this
      // gist — real data always wins underneath it, this just puts the
      // still-pending one back on top of it, same as it looked before a
      // reload wiped the in-memory copy.
      const pending = (await getPendingCommentsByGist()).get(gistId) ?? [];
      const withPending = pending.length ? [...pending, ...data] : data;
      set((s) => ({
        itemsByGist: { ...s.itemsByGist, [gistId]: withPending },
        loadingByGist: { ...s.loadingByGist, [gistId]: false },
        hasMoreByGist: { ...s.hasMoreByGist, [gistId]: data.length >= COMMENTS_PAGE_SIZE },
      }));
      return withPending;
    } catch (err) {
      // Leave itemsByGist untouched on failure (not "cached" as empty) —
      // errorByGist is what actually tells the panel this was a real
      // failure, not a still-loading or genuinely-empty thread, so it can
      // show a distinct "failed to load, retry" state instead of either.
      set((s) => ({
        loadingByGist: { ...s.loadingByGist, [gistId]: false },
        errorByGist: { ...s.errorByGist, [gistId]: true },
        error: apiErrorMessage(err, "Failed to load comments"),
      }));
      return [];
    }
  },

  prefetchBatch: async (gistIds, limit = COMMENTS_PAGE_SIZE) => {
    // Only ask for gists that aren't already cached — a prefetch shouldn't
    // stomp on comments already loaded (e.g. from an earlier visit, or a
    // previous overlapping prefetch).
    const uncached = gistIds.filter((id) => !get().itemsByGist[id]);
    if (uncached.length === 0) return;
    try {
      const res = await apiGet<Record<string, Comment[]>>("/comments/batch", {
        params: { gist_ids: uncached.join(","), limit },
      });
      if (res) {
        // Same overlay as listByGist — a prefetched gist populates
        // itemsByGist too, so without this, opening a comment panel for a
        // gist that was only ever prefetched (not individually fetched via
        // listByGist) would skip the pending-comment overlay entirely,
        // since listByGist's own cache check returns early once this has
        // already filled the slot.
        const pendingByGist = await getPendingCommentsByGist();
        const withPending: Record<string, Comment[]> = {};
        for (const [id, comments] of Object.entries(res)) {
          const pending = pendingByGist.get(id);
          withPending[id] = pending?.length ? [...pending, ...comments] : comments;
        }
        set((s) => {
          const hasMoreByGist = { ...s.hasMoreByGist };
          for (const [id, comments] of Object.entries(res)) {
            hasMoreByGist[id] = comments.length >= limit;
          }
          return { itemsByGist: { ...s.itemsByGist, ...withPending }, hasMoreByGist };
        });
      }
    } catch {
      // Best-effort — if the batch endpoint is unreachable, each gist's own
      // listByGist call still covers it whenever that gist actually gets visited.
    }
  },

  loadMoreByGist: async (gistId) => {
    const state = get();
    if (state.loadingMoreByGist[gistId] || state.hasMoreByGist[gistId] === false) return;
    const current = state.itemsByGist[gistId] ?? [];
    const oldest = current[current.length - 1];
    if (!oldest) return; // nothing loaded yet — that's listByGist's job, not this one

    set((s) => ({ loadingMoreByGist: { ...s.loadingMoreByGist, [gistId]: true } }));
    try {
      const data =
        (await apiGet<Comment[]>(`/comments/gist/${encodeURIComponent(gistId)}`, {
          params: { cursor: oldest.comment_id, limit: COMMENTS_PAGE_SIZE },
        })) ?? [];
      set((s) => ({
        itemsByGist: { ...s.itemsByGist, [gistId]: [...(s.itemsByGist[gistId] ?? []), ...data] },
        hasMoreByGist: { ...s.hasMoreByGist, [gistId]: data.length >= COMMENTS_PAGE_SIZE },
        loadingMoreByGist: { ...s.loadingMoreByGist, [gistId]: false },
      }));
    } catch {
      // Demo gist (fake id against a real backend) or genuinely unreachable
      // — either way there's nothing further to paginate through here.
      set((s) => ({
        hasMoreByGist: { ...s.hasMoreByGist, [gistId]: false },
        loadingMoreByGist: { ...s.loadingMoreByGist, [gistId]: false },
      }));
    }
  },

  create: async (rawPayload) => {
    const { parent, ...payload } = rawPayload;
    if (parent) return createReply(set, get, payload, parent);
    // Offline — queue it and show an optimistic comment immediately, same
    // pattern as gistStore.create(). No error, no "still saving" caveat
    // needed here the way an offline gist gets one: unlike a gist (which
    // needs its own real gist_id to be shareable/reactable before it's
    // synced), a comment has nothing else waiting on it, so it can just
    // look sent.
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const queued = await enqueue({ type: "create-comment", payload: { gist_id: payload.gist_id, text: payload.text, ...livelyOf(payload) } });
      const optimistic = buildOfflineComment(payload.gist_id, payload.text, queued.id, queued.ts, livelyOf(payload));
      set((s) => ({
        itemsByGist: {
          ...s.itemsByGist,
          [payload.gist_id]: [optimistic, ...(s.itemsByGist[payload.gist_id] ?? [])],
        },
      }));
      return optimistic;
    }
    // Online, but optimistic too now — same placeholder shape/helper the
    // offline branch above already uses (same "offline-" id prefix, so the
    // existing "can't react to a not-yet-synced comment" guards elsewhere
    // just work), inserted before the request rather than after it. A
    // comment has nothing else waiting on it (see the offline branch's own
    // reasoning above), so there's nothing lost by showing it immediately
    // and quietly reconciling once the real one comes back.
    const tempId = crypto.randomUUID();
    const optimistic = buildOfflineComment(payload.gist_id, payload.text, tempId, Date.now(), livelyOf(payload));
    set((s) => ({
      itemsByGist: {
        ...s.itemsByGist,
        [payload.gist_id]: [optimistic, ...(s.itemsByGist[payload.gist_id] ?? [])],
      },
    }));
    try {
      const res = await api.post<ApiEnvelope<Comment>>("/comments", payload);
      const created = res.data?.data;
      if (created) {
        // The backend fires the `comment:created` WS broadcast BEFORE it
        // even sends this REST response back (see comment.controller.ts) —
        // a plain WS push reaching the browser is typically faster than a
        // full HTTP response round trip, so the module-level subscriber
        // below can easily insert this exact comment (by its REAL id)
        // before this ever resolves. This reconciliation has to handle
        // both: drop OUR OWN optimistic placeholder wherever it now sits
        // in the list (not necessarily still at index 0, if anything else
        // arrived in the meantime), and skip re-inserting the real comment
        // if the WS push already beat us to it.
        set((s) => {
          const withoutPlaceholder = (s.itemsByGist[payload.gist_id] ?? []).filter(
            (c) => c.comment_id !== optimistic.comment_id,
          );
          const alreadyPresent = withoutPlaceholder.some((c) => c.comment_id === created.comment_id);
          return {
            itemsByGist: {
              ...s.itemsByGist,
              [payload.gist_id]: alreadyPresent ? withoutPlaceholder : [created, ...withoutPlaceholder],
            },
          };
        });
      }
      return created;
    } catch (err) {
      // Roll back — drop the placeholder, same "undo exactly this call's
      // own change" reasoning every other optimistic action in this app
      // already follows.
      set((s) => ({
        itemsByGist: {
          ...s.itemsByGist,
          [payload.gist_id]: (s.itemsByGist[payload.gist_id] ?? []).filter(
            (c) => c.comment_id !== optimistic.comment_id,
          ),
        },
        error: apiErrorMessage(err, "Failed to create comment"),
      }));
      throw err;
    }
  },

  setPinned: async (commentId, gistId, pinned) => {
    const before = get().itemsByGist[gistId];
    set((s) => ({ itemsByGist: { ...s.itemsByGist, [gistId]: applyPin(s.itemsByGist[gistId] ?? [], commentId, pinned) } }));
    try {
      if (pinned) await api.put(`/comments/${encodeURIComponent(commentId)}/pin`);
      else await api.delete(`/comments/${encodeURIComponent(commentId)}/pin`);
    } catch (err) {
      if (before) set((s) => ({ itemsByGist: { ...s.itemsByGist, [gistId]: before } }));
      set({ error: apiErrorMessage(err, "Couldn't pin that comment") });
      throw err;
    }
  },

  remove: async (commentId, gistId) => {
    // Optimistic — remember exactly what was there so a failed request can
    // put everything back (a top-level comment takes its replies with it;
    // a reply takes the replies under it).
    const before = get();
    const topList = before.itemsByGist[gistId] ?? [];
    const topIdx = topList.findIndex((c) => c.comment_id === commentId);
    let restore: () => void = () => {};
    if (topIdx !== -1) {
      const item = topList[topIdx];
      const thread = before.repliesByRoot[commentId];
      set((s) => {
        const repliesByRoot = { ...s.repliesByRoot };
        delete repliesByRoot[commentId];
        return {
          itemsByGist: { ...s.itemsByGist, [gistId]: (s.itemsByGist[gistId] ?? []).filter((c) => c.comment_id !== commentId) },
          repliesByRoot,
        };
      });
      restore = () =>
        set((s) => {
          const list = s.itemsByGist[gistId] ?? [];
          return {
            itemsByGist: { ...s.itemsByGist, [gistId]: [...list.slice(0, topIdx), item, ...list.slice(topIdx)] },
            repliesByRoot: thread ? { ...s.repliesByRoot, [commentId]: thread } : s.repliesByRoot,
          };
        });
    } else {
      const found = Object.entries(before.repliesByRoot).find(([, l]) => l.some((c) => c.comment_id === commentId));
      if (found) {
        const [rootId, list] = found;
        const gone = new Set<string>([commentId]);
        // Replies come oldest-first, so a parent always precedes its children.
        for (const c of list) if (c.parent_comment_id && gone.has(c.parent_comment_id)) gone.add(c.comment_id);
        set((s) => ({
          repliesByRoot: { ...s.repliesByRoot, [rootId]: (s.repliesByRoot[rootId] ?? []).filter((c) => !gone.has(c.comment_id)) },
        }));
        restore = () => set((s) => ({ repliesByRoot: { ...s.repliesByRoot, [rootId]: list } }));
      }
    }
    try {
      await api.delete(`/comments/${encodeURIComponent(commentId)}`);
    } catch (err) {
      restore();
      set({ error: apiErrorMessage(err, "Failed to delete comment") });
      throw err;
    }
  },

  reactComment: async (commentId, gistId, type, opts) => {
    let previous: Comment | undefined;
    set((s) => {
      const r = patchComment(s, gistId, commentId, (c) => ({
        ...c,
        ...(opts?.asAuthor ? { author_liked: true } : {}),
        // Total count only grows the first time you react — picking
        // a different type later (there's only ever LOVE right now,
        // but this stays correct if that changes) would still just be
        // one reaction. unreactComment below is the actual toggle-off.
        reactions_count: (c.reactions_count ?? 0) + (c.my_reaction ? 0 : 1),
        my_reaction: type,
      }));
      previous = r.previous;
      return r.patch;
    });

    try {
      await api.post("/reactions", { entity_type: "COMMENT", entity_id: commentId, type });
    } catch (err) {
      if (previous) {
        const prev = previous;
        set((s) => patchComment(s, gistId, commentId, () => prev).patch);
      }
      set({ error: apiErrorMessage(err, "Failed to react") });
      throw err;
    }
  },

  unreactComment: async (commentId, gistId, opts) => {
    let previous: Comment | undefined;
    set((s) => {
      const r = patchComment(s, gistId, commentId, (c) => ({
        ...c,
        ...(opts?.asAuthor ? { author_liked: false } : {}),
        reactions_count: Math.max(0, (c.reactions_count ?? 0) - (c.my_reaction ? 1 : 0)),
        my_reaction: null,
      }));
      previous = r.previous;
      return r.patch;
    });

    try {
      await api.delete(`/reactions/entity/COMMENT/${encodeURIComponent(commentId)}`);
    } catch (err) {
      if (previous) {
        const prev = previous;
        set((s) => patchComment(s, gistId, commentId, () => prev).patch);
      }
      set({ error: apiErrorMessage(err, "Failed to remove reaction") });
      throw err;
    }
  },
}));

/** Posting a reply (to a top-level comment or to another reply). Lives
 * outside the store literal only to keep that readable. Same optimistic
 * placeholder-then-reconcile idea as a top-level comment, except there's no
 * offline queue for replies: a reply points at a parent that must exist, so
 * it's simply refused while offline instead of risking a replay later
 * pointing at nothing. */
async function createReply(
  set: (fn: (s: CommentState) => Partial<CommentState>) => void,
  get: () => CommentState,
  payload: { gist_id: string; text: string; kind?: string; payload?: Record<string, unknown> },
  parent: Comment,
): Promise<Comment | undefined> {
  if (parent.comment_id.startsWith("offline-")) {
    throw new Error("Still sending that comment — reply once it has synced.");
  }
  const rootId = rootIdOf(parent);
  const gistId = payload.gist_id;
  const depth = (parent.depth ?? 0) + 1;
  // Offline: queue it (it replays in order on reconnect) and show it right
  // away, exactly like an offline top-level comment. The parent is already
  // on the server, so the replay has something real to point at.
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const queued = await enqueue({
      type: "create-comment",
      payload: { gist_id: gistId, text: payload.text, parent_comment_id: parent.comment_id, root_comment_id: rootId, depth, ...livelyOf(payload) },
    });
    const pending = buildOfflineComment(gistId, payload.text, queued.id, queued.ts, {
      parent_comment_id: parent.comment_id,
      root_comment_id: rootId,
      depth,
      ...livelyOf(payload),
    });
    set((s) => ({
      repliesByRoot: s.repliesByRoot[rootId]
        ? { ...s.repliesByRoot, [rootId]: [...s.repliesByRoot[rootId], pending] }
        : s.repliesByRoot,
      itemsByGist: s.repliesByRoot[rootId]
        ? s.itemsByGist
        : {
            ...s.itemsByGist,
            [gistId]: (s.itemsByGist[gistId] ?? []).map((c) =>
              c.comment_id === rootId ? { ...c, reply_count: (c.reply_count ?? 0) + 1 } : c,
            ),
          },
    }));
    return pending;
  }
  const threadLoaded = !!get().repliesByRoot[rootId];
  const tempId = crypto.randomUUID();
  const optimistic = buildOfflineComment(gistId, payload.text, tempId, Date.now(), {
    parent_comment_id: parent.comment_id,
    root_comment_id: rootId,
    depth,
    ...livelyOf(payload),
  });
  if (threadLoaded) {
    set((s) => ({ repliesByRoot: { ...s.repliesByRoot, [rootId]: [...(s.repliesByRoot[rootId] ?? []), optimistic] } }));
  }
  try {
    const res = await api.post<ApiEnvelope<Comment>>("/comments", { ...payload, parent_comment_id: parent.comment_id });
    const created = res.data?.data;
    if (created) {
      set((s) => {
        const loaded = s.repliesByRoot[rootId];
        if (!loaded) {
          // Thread wasn't open — just keep the "N replies" pill honest.
          return {
            itemsByGist: {
              ...s.itemsByGist,
              [gistId]: (s.itemsByGist[gistId] ?? []).map((c) =>
                c.comment_id === rootId ? { ...c, reply_count: (c.reply_count ?? 0) + 1 } : c,
              ),
            },
          };
        }
        const withoutPlaceholder = loaded.filter((c) => c.comment_id !== optimistic.comment_id);
        const alreadyPresent = withoutPlaceholder.some((c) => c.comment_id === created.comment_id);
        return {
          repliesByRoot: {
            ...s.repliesByRoot,
            [rootId]: alreadyPresent ? withoutPlaceholder : [...withoutPlaceholder, created],
          },
        };
      });
    }
    // The thread's own fetch may have started before this reply existed; its
    // answer would then overwrite the list without it. Ask again.
    if (get().threadLoading[rootId]) void get().loadThread(rootId, { force: true });
    return created;
  } catch (err) {
    set((s) => ({
      repliesByRoot: s.repliesByRoot[rootId]
        ? { ...s.repliesByRoot, [rootId]: s.repliesByRoot[rootId].filter((c) => c.comment_id !== optimistic.comment_id) }
        : s.repliesByRoot,
      error: apiErrorMessage(err, "Failed to post reply"),
    }));
    throw err;
  }
}

/** The total to show in a comments header: comments AND replies. Takes the
 * server's own count, but never less than what's already on screen — so the
 * number still appears (and stays right) if the server's count is missing,
 * stale, or hasn't caught up with a reply you just sent. */
export function useCommentTotal(gist: { gist_id?: string; counts?: { comments_count?: number } } | undefined): number {
  const gistId = gist?.gist_id;
  const items = useCommentStore((s) => (gistId ? s.itemsByGist[gistId] : undefined));
  const replies = useCommentStore((s) => s.repliesByRoot);
  const known = (items ?? []).reduce(
    (n, c) => (c.comment_id.startsWith("offline-") ? n : n + 1 + (replies[c.comment_id]?.length ?? c.reply_count ?? 0)),
    0,
  );
  return Math.max(Number(gist?.counts?.comments_count ?? 0), known);
}

// One shared subscription for the whole app: a comment created by anyone
// else, on a gist you already have open/cached, slides straight into the
// list instead of waiting for you to leave and come back. Module-level (not
// component-level) so it keeps working regardless of which panel is mounted.
//
// Dev-mode Fast Refresh re-runs this module every time this file is
// edited — wsClient is a separate, stable singleton, so without this
// guard each reload would leave one more stale listener attached to it
// permanently (same issue fixed in gistStore.ts's own WS subscriptions —
// see its comment for the full reasoning). Storing the unsubscribe on
// globalThis, which survives a module reload unlike a plain module-level
// variable, means each reload tears down its predecessor first.
const commentWsHandles = globalThis as unknown as { __kamposCommentCreatedUnsub?: () => void; __kamposCommentPinnedUnsub?: () => void };
commentWsHandles.__kamposCommentCreatedUnsub?.();

if (typeof window !== "undefined") {
  commentWsHandles.__kamposCommentCreatedUnsub = wsClient.subscribe("comment:created", (payload) => {
    const comment = (payload as { comment?: Comment } | undefined)?.comment;
    if (!comment?.gist_id || !comment?.comment_id) return;

    const state = useCommentStore.getState();

    // A reply: it belongs to a thread, not the top-level list.
    if (comment.parent_comment_id) {
      const rootId = rootIdOf(comment);
      const myAvitag = useAuthStore.getState().avitag;
      const mine = !!comment.avitag && comment.avitag === myAvitag;
      const thread = state.repliesByRoot[rootId];
      if (!thread) {
        // Thread not open here: just keep the pill's count right (my own
        // replies are counted by create() itself, so skip those).
        if (!mine && state.itemsByGist[comment.gist_id]) {
          useCommentStore.setState((s) => ({
            itemsByGist: {
              ...s.itemsByGist,
              [comment.gist_id]: (s.itemsByGist[comment.gist_id] ?? []).map((c) =>
                c.comment_id === rootId ? { ...c, reply_count: (c.reply_count ?? 0) + 1 } : c,
              ),
            },
          }));
        }
        return;
      }
      if (thread.some((c) => c.comment_id === comment.comment_id)) return;
      // Same trick as top-level: swap my own still-pending placeholder (same
      // parent, same words) for the real one instead of showing both.
      const placeholder = mine
        ? thread.find(
            (c) =>
              c.comment_id.startsWith("offline-") &&
              c.parent_comment_id === comment.parent_comment_id &&
              c.text === comment.text,
          )
        : undefined;
      useCommentStore.setState((s) => ({
        repliesByRoot: {
          ...s.repliesByRoot,
          [rootId]: [...(s.repliesByRoot[rootId] ?? []).filter((c) => c.comment_id !== placeholder?.comment_id), comment],
        },
        recentlyLiveIds: mine ? s.recentlyLiveIds : { ...s.recentlyLiveIds, [comment.comment_id]: true },
      }));
      if (!mine) {
        setTimeout(() => {
          useCommentStore.setState((s) => {
            if (!s.recentlyLiveIds[comment.comment_id]) return s;
            const next = { ...s.recentlyLiveIds };
            delete next[comment.comment_id];
            return { recentlyLiveIds: next };
          });
        }, 2500);
      }
      return;
    }
    const existing = state.itemsByGist[comment.gist_id];
    // Not cached at all — whoever visits this gist next will fetch fresh
    // and get it naturally, nothing to do here.
    if (!existing) return;
    // Dedup against a comment already fully reconciled (either an earlier
    // delivery of this same broadcast, or create()'s own await already won
    // the race and finished reconciling first).
    if (existing.some((c) => c.comment_id === comment.comment_id)) return;

    // This broadcast fires before the REST response even comes back (see
    // create()'s own comment on this), so it can easily arrive WHILE our
    // own optimistic placeholder (a different, temporary "offline-" id —
    // see buildOfflineComment) is still sitting in the list. If this is
    // that same comment coming back around — same author, still exactly
    // one of our own not-yet-reconciled placeholders present — swap the
    // placeholder for the real thing instead of appending both, which
    // would otherwise flash a visible duplicate for the brief window
    // until create()'s own reconciliation runs.
    const myAvitag = useAuthStore.getState().avitag;
    const ownPlaceholder =
      comment.avitag && comment.avitag === myAvitag
        ? existing.find((c) => c.comment_id.startsWith("offline-"))
        : undefined;
    const withoutPlaceholder = ownPlaceholder
      ? existing.filter((c) => c.comment_id !== ownPlaceholder.comment_id)
      : existing;

    useCommentStore.setState((s) => ({
      itemsByGist: { ...s.itemsByGist, [comment.gist_id]: [comment, ...withoutPlaceholder] },
      recentlyLiveIds: { ...s.recentlyLiveIds, [comment.comment_id]: true },
    }));
    setTimeout(() => {
      useCommentStore.setState((s) => {
        if (!s.recentlyLiveIds[comment.comment_id]) return s;
        const next = { ...s.recentlyLiveIds };
        delete next[comment.comment_id];
        return { recentlyLiveIds: next };
      });
    }, 2500);
  });
}

// The gist's author pinned/unpinned a comment (from any device): every open
// copy of this gist's comments follows.
commentWsHandles.__kamposCommentPinnedUnsub?.();
if (typeof window !== "undefined") {
  commentWsHandles.__kamposCommentPinnedUnsub = wsClient.subscribe("comment:pinned", (payload) => {
    const p = payload as { gist_id?: string; comment_id?: string; pinned?: boolean } | undefined;
    if (!p?.gist_id || !p.comment_id) return;
    const list = useCommentStore.getState().itemsByGist[p.gist_id];
    if (!list) return;
    useCommentStore.setState((s) => ({ itemsByGist: { ...s.itemsByGist, [p.gist_id!]: applyPin(s.itemsByGist[p.gist_id!] ?? [], p.comment_id!, !!p.pinned) } }));
  });
}
