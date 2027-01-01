"use client";

import { useCallback, useEffect, useMemo } from "react";
import { create } from "zustand";
import { apiGet } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { uploadMediaDirect, type MediaUploadSignature } from "@/lib/media";
import { requireAuth } from "@/lib/requireAuth";
import { playSound } from "@/lib/sounds";
import { useAuthStore, useIsAdmin } from "@/stores/authStore";
import { useCommentStore } from "@/stores/commentStore";
import { useSpotStore, type SpotComment } from "@/stores/spotStore";
import type { Comment } from "@/types";
import { isBigEmoji, type LifeAuthor, type LifeComment } from "./model";
import { useLifeUi } from "./lifeStore";
import type { LifeApi, NewContent } from "./types";

/**
 * The REAL data layer for the lively comments. It reads and writes through the
 * same stores the old comment screens used (commentStore for gists,
 * spotStore for spots — so live arrivals, offline sending, optimistic
 * updates and rollbacks all behave as before) and dresses their comments up
 * as `LifeComment`s for the new UI. Feeds the `LifeApi` the UI talks to.
 */

type Raw = Comment | SpotComment;

export interface RealScope {
  kind: "gist" | "spot";
  /** gist_id / spot_id */
  id: string | undefined;
  /** who posted the gist/spot */
  author: { avitag?: string | null; name?: string | null; imageUrl?: string | null; campus?: string | null; major?: string | null };
  /** the server's own total for the header (comments + replies), if known */
  total?: number;
  /** only load comments while true (e.g. while a sheet is open) */
  enabled?: boolean;
}

/* ---------- which reply is being answered, and the "Continue thread" trail ---------- */

interface NavState {
  replyTo: Record<string, string | null>;
  drill: Record<string, string[]>;
  setReplyTo: (scope: string, id: string | null) => void;
  setDrill: (scope: string, ids: string[]) => void;
}
const useNav = create<NavState>((set) => ({
  replyTo: {},
  drill: {},
  setReplyTo: (scope, id) => set((s) => ({ replyTo: { ...s.replyTo, [scope]: id } })),
  setDrill: (scope, ids) => set((s) => ({ drill: { ...s.drill, [scope]: ids } })),
}));

const EMPTY: Raw[] = [];
const EMPTY_MAP: Record<string, Raw[]> = {};
const inflight = new Set<string>();

const isPending = (id: string) => id.startsWith("offline-");

/* ---------- backend comment → what the UI draws ---------- */

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function toLife(c: Raw, gistAuthor: string | undefined, viewer: string | null): LifeComment {
  const handle = c.avitag ?? "someone";
  const author: LifeAuthor = {
    name: c.first_name?.trim() || handle,
    handle,
    href: c.avitag ? `/${c.avitag}` : undefined,
    campus: c.campus_tag ?? undefined,
    major: c.major_tag ?? undefined,
    imageUrl: c.image_url ?? null,
    isGistAuthor: !!gistAuthor && c.avitag === gistAuthor,
  };
  const p = (c.payload ?? null) as Record<string, unknown> | null;
  const out: LifeComment = {
    id: c.comment_id,
    parentId: c.parent_comment_id ?? null,
    rootId: c.root_comment_id ?? c.comment_id,
    author,
    time: isPending(c.comment_id) ? "now" : timeAgo(c.commented_at),
    kind: "text",
    text: c.text,
    likes: c.reactions_count ?? 0,
    liked: !!c.my_reaction,
    authorLiked: !!c.author_liked,
    pinned: !!c.pinned,
    mine: !!viewer && c.avitag === viewer,
    pending: isPending(c.comment_id),
    replyCount: c.reply_count ?? 0,
  };

  switch (c.kind) {
    case "gif": {
      const url = str(p?.url);
      if (!url) break;
      out.kind = "gif";
      out.gifUrl = url;
      out.gifW = numOrNull(p?.w);
      out.gifH = numOrNull(p?.h);
      out.gifTitle = str(p?.title) ?? "";
      out.text = str(p?.caption);
      break;
    }
    case "sticker": {
      const ref = p?.ref as { k?: unknown; v?: unknown } | undefined;
      if (ref && (ref.k === "txt" || ref.k === "emo" || ref.k === "bird") && typeof ref.v === "number") {
        out.kind = "sticker";
        out.sticker = { k: ref.k, v: ref.v };
        out.text = undefined;
      } else if (str(p?.url)) {
        out.kind = "sticker";
        out.stickerUrl = str(p?.url);
        out.stickerW = numOrNull(p?.w);
        out.stickerH = numOrNull(p?.h);
        out.stickerTitle = str(p?.title) ?? "";
        out.text = undefined;
      }
      break;
    }
    case "voice": {
      const url = str(p?.url);
      const wave = Array.isArray(p?.wave) ? (p.wave as unknown[]).filter((n): n is number => typeof n === "number") : [];
      if (!url || wave.length === 0) break;
      out.kind = "voice";
      out.voice = { url, dur: typeof p?.dur === "number" ? p.dur : 1, wave };
      out.text = undefined;
      break;
    }
    case "chip":
      out.kind = "chip";
      out.chip = c.text;
      break;
    case "big":
      out.kind = "big";
      out.emoji = c.text;
      break;
  }
  return out;
}

/** All comments below `id` in a flat oldest-first thread. */
function descendantsIn(list: Raw[], id: string): Raw[] {
  const under = new Set<string>([id]);
  const out: Raw[] = [];
  // replies are oldest-first, so a parent always comes before its children
  for (const c of list) {
    if (c.parent_comment_id && under.has(c.parent_comment_id)) {
      under.add(c.comment_id);
      out.push(c);
    }
  }
  return out;
}

export function useRealLife(scope: RealScope): LifeApi {
  const { kind, id: scopeId, author: authorInfo, enabled = true } = scope;
  const navKey = `${kind}:${scopeId ?? "none"}`;
  const isGist = kind === "gist";

  const viewer = useAuthStore((s) => s.avitag);
  const isAdmin = useIsAdmin();
  const viewerIsAuthor = !!viewer && !!authorInfo.avitag && viewer === authorInfo.avitag;
  const ui = useLifeUi();

  /* ---------- raw data from the two stores (only the one for this scope is used) ---------- */
  const gistTop = useCommentStore((s) => (isGist && scopeId ? s.itemsByGist[scopeId] : undefined));
  const spotTop = useSpotStore((s) => (!isGist && scopeId ? s.commentsBySpot[scopeId] : undefined));
  const gistReplies = useCommentStore((s) => s.repliesByRoot);
  const spotReplies = useSpotStore((s) => s.repliesByRoot);
  const gistThreadLoading = useCommentStore((s) => s.threadLoading);
  const gistThreadError = useCommentStore((s) => s.threadError);
  const spotThreadLoading = useSpotStore((s) => s.threadLoading);
  const spotThreadError = useSpotStore((s) => s.threadError);
  const gistError = useCommentStore((s) => (isGist && scopeId ? !!s.errorByGist[scopeId] : false));
  const spotError = useSpotStore((s) => (!isGist && scopeId ? !!s.commentsErrorBySpot[scopeId] : false));
  const hasMoreG = useCommentStore((s) => (isGist && scopeId ? s.hasMoreByGist[scopeId] === true : false));
  const loadingMoreG = useCommentStore((s) => (isGist && scopeId ? !!s.loadingMoreByGist[scopeId] : false));
  const liveIds = useCommentStore((s) => s.recentlyLiveIds);
  const spotCount = useSpotStore((s) => (!isGist && scopeId ? s.spots.find((sp) => sp.spot_id === scopeId)?.comments_count : undefined));

  const topRaw: Raw[] = (isGist ? gistTop : spotTop) ?? EMPTY;
  const repliesMap: Record<string, Raw[]> = (isGist ? gistReplies : spotReplies) ?? EMPTY_MAP;
  const loaded = (isGist ? gistTop : spotTop) !== undefined;

  /* ---------- first load ---------- */
  useEffect(() => {
    if (!scopeId || !enabled) return;
    const key = navKey;
    if (inflight.has(key)) return;
    if (isGist) {
      if (useCommentStore.getState().itemsByGist[scopeId]) return; // cached, and kept fresh by live updates
      inflight.add(key);
      void useCommentStore
        .getState()
        .listByGist(scopeId)
        .catch(() => {})
        .finally(() => inflight.delete(key));
    } else {
      // Spot comments have no live feed, so refresh each time the sheet opens.
      inflight.add(key);
      void useSpotStore
        .getState()
        .fetchComments(scopeId)
        .catch(() => {})
        .finally(() => inflight.delete(key));
    }
  }, [scopeId, enabled, isGist, navKey]);

  /* ---------- navigation state ---------- */
  const replyToId = useNav((s) => s.replyTo[navKey] ?? null);
  const drillIds = useNav((s) => s.drill[navKey]);

  const gistAuthorHandle = authorInfo.avitag ?? undefined;

  const allRaw = useMemo(() => {
    const m = new Map<string, Raw>();
    topRaw.forEach((c) => m.set(c.comment_id, c));
    Object.values(repliesMap).forEach((l) => l.forEach((c) => m.set(c.comment_id, c)));
    return m;
  }, [topRaw, repliesMap]);

  const lifeById = useMemo(() => {
    const m = new Map<string, LifeComment>();
    allRaw.forEach((c, id) => {
      const life = toLife(c, gistAuthorHandle, viewer);
      // Once a thread is loaded, its own list is the truth (the server's count goes stale as replies come and go).
      const thread = life.parentId ? undefined : repliesMap[id];
      if (thread) life.replyCount = thread.length;
      m.set(id, life);
    });
    return m;
  }, [allRaw, gistAuthorHandle, viewer, repliesMap]);

  const drillId = drillIds && drillIds.length ? drillIds[drillIds.length - 1] : null;

  const tops = useMemo(() => {
    if (drillId) {
      const d = lifeById.get(drillId);
      const raw = allRaw.get(drillId);
      if (d && raw) {
        const thread = repliesMap[d.rootId] ?? [];
        return [{ ...d, replyCount: descendantsIn(thread, d.id).length }];
      }
    }
    const list = topRaw.map((c) => lifeById.get(c.comment_id)).filter((c): c is LifeComment => !!c);
    // the pinned one always leads, whatever order the rest arrived in
    return [...list.filter((c) => c.pinned), ...list.filter((c) => !c.pinned)];
  }, [drillId, lifeById, allRaw, repliesMap, topRaw]);

  const repliesOf = useCallback(
    (id: string) => {
      const raw = allRaw.get(id);
      if (!raw) return [];
      const root = raw.root_comment_id ?? raw.comment_id;
      const thread = repliesMap[root] ?? [];
      const list = id === root ? thread : descendantsIn(thread, id);
      return list.map((c) => lifeById.get(c.comment_id)).filter((c): c is LifeComment => !!c);
    },
    [allRaw, repliesMap, lifeById],
  );

  const drillTrail = useMemo(
    () => (drillIds ?? []).map((id) => lifeById.get(id)).filter((c): c is LifeComment => !!c),
    [drillIds, lifeById],
  );

  const pinnedRaw = topRaw.find((c) => c.pinned);
  const pinned = pinnedRaw ? (lifeById.get(pinnedRaw.comment_id) ?? null) : null;
  const replyTo = replyToId ? (lifeById.get(replyToId) ?? null) : null;

  const known = useMemo(
    () => topRaw.reduce((n, c) => (isPending(c.comment_id) ? n : n + 1 + (repliesMap[c.comment_id]?.length ?? c.reply_count ?? 0)), 0),
    [topRaw, repliesMap],
  );
  const total = Math.max(isGist ? (scope.total ?? 0) : (spotCount ?? 0), known);

  const status: LifeApi["status"] = loaded ? (topRaw.length === 0 ? "empty" : "ready") : (isGist ? gistError : spotError) ? "error" : "loading";

  /* ---------- helpers ---------- */
  const toastErr = useCallback(
    (err: unknown, fallback: string) => {
      const msg = err instanceof Error && err.message ? err.message : fallback;
      ui.showToast(msg.length > 80 ? fallback : msg);
    },
    [ui],
  );

  const loadThread = useCallback(
    (rootId: string, force = false) => {
      if (isGist) void useCommentStore.getState().loadThread(rootId, { force });
      else void useSpotStore.getState().loadThread(rootId, { force });
    },
    [isGist],
  );

  const rootOf = useCallback((id: string) => lifeById.get(id)?.rootId ?? id, [lifeById]);

  /* ---------- actions ---------- */

  const like = useCallback(
    (id: string) => {
      const c = lifeById.get(id);
      if (!c || !scopeId) return;
      if (c.pending) {
        ui.showToast("Still sending that one…");
        return;
      }
      if (!requireAuth("react to comments")) return;
      const asAuthor = viewerIsAuthor && !c.author.isGistAuthor;
      const had = c.liked;
      if (!had) playSound("pop");
      const run = isGist
        ? had
          ? useCommentStore.getState().unreactComment(id, scopeId, { asAuthor })
          : useCommentStore.getState().reactComment(id, scopeId, "LOVE", { asAuthor })
        : had
          ? useSpotStore.getState().unreactSpotComment(scopeId, id, { asAuthor })
          : useSpotStore.getState().reactSpotComment(scopeId, id, { asAuthor });
      run.catch((err) => toastErr(err, "Couldn't react. Try again"));
      if (asAuthor && !had) ui.showToast(c.mine ? `${authorInfo.avitag} liked your comment` : `${authorInfo.avitag} liked ${c.author.handle}'s comment`);
    },
    [lifeById, scopeId, isGist, viewerIsAuthor, ui, toastErr, authorInfo.avitag],
  );

  const pin = useCallback(
    (id: string) => {
      const c = lifeById.get(id);
      if (!c || !scopeId || c.pending) return;
      const on = !c.pinned;
      const run = isGist ? useCommentStore.getState().setPinned(id, scopeId, on) : useSpotStore.getState().setSpotCommentPinned(scopeId, id, on);
      run
        .then(() => {
          ui.showToast(on ? "Pinned to the top" : "Unpinned");
          if (on) ui.flash(id);
        })
        .catch((err) => toastErr(err, "Couldn't pin that comment"));
    },
    [lifeById, scopeId, isGist, ui, toastErr],
  );

  const remove = useCallback(
    (id: string) => {
      if (!scopeId) return;
      if (ui.delAsk !== id) {
        ui.askDelete(id);
        return;
      }
      ui.askDelete(null);
      const raw = allRaw.get(id);
      if (!raw) return;
      // stop a playing voice note that is about to disappear
      if (ui.playing) {
        const root = raw.root_comment_id ?? raw.comment_id;
        const gone = new Set<string>([id, ...descendantsIn(repliesMap[root] ?? [], id).map((c) => c.comment_id)]);
        if (gone.has(ui.playing.id)) ui.stopPlayback();
      }
      // leave a drill-down that is about to vanish
      if (drillIds?.includes(id)) useNav.getState().setDrill(navKey, drillIds.slice(0, drillIds.indexOf(id)));
      if (replyToId === id) useNav.getState().setReplyTo(navKey, null);
      const run = isGist ? useCommentStore.getState().remove(id, scopeId) : useSpotStore.getState().removeSpotComment(scopeId, id);
      run.then(
        () => {
          playSound("delete");
          ui.showToast("Comment deleted");
        },
        (err) => toastErr(err, "Couldn't delete that comment"),
      );
    },
    [scopeId, ui, allRaw, repliesMap, drillIds, navKey, replyToId, isGist, toastErr],
  );

  const startReply = useCallback(
    (id: string) => {
      const c = lifeById.get(id);
      if (!c) return;
      if (c.pending) {
        ui.showToast("Still sending that one. Reply in a moment");
        return;
      }
      if (!requireAuth("reply to comments")) return;
      useNav.getState().setReplyTo(navKey, id);
      ui.setOpen(c.rootId, true);
      loadThread(c.rootId);
    },
    [lifeById, navKey, ui, loadThread],
  );

  /** Uploads a recorded voice note straight to the media host and returns what the backend needs. */
  const uploadVoice = useCallback(
    async (voice: { dur: number; wave: number[]; url?: string; blob?: Blob }): Promise<Record<string, unknown>> => {
      if (!voice.blob) throw new Error("That recording is missing");
      const sig = await apiGet<MediaUploadSignature>(isGist ? "/comments/voice/signature" : "/spot-comments/voice/signature");
      if (!sig) throw new Error("Couldn't start the upload");
      const blob = voice.blob;
      const t = blob.type;
      // Not ".webm": the media host serves that as a *video* (and blocks it once the
      // video allowance is used up). ".weba" is the same audio, served as plain audio.
      const ext = t.includes("mp4") || t.includes("aac") ? "m4a" : t.includes("ogg") ? "ogg" : "weba";
      const up = await uploadMediaDirect(blob, `voice.${ext}`, sig);
      return { media_url: up.secure_url, public_id: up.public_id, dur: voice.dur, wave: voice.wave };
    },
    [isGist],
  );

  const post = useCallback(
    async (content: NewContent): Promise<string | null> => {
      if (!scopeId) return null;
      if (!requireAuth("leave a comment")) return null;

      let text = "";
      const cKind: string = content.kind;
      let payload: Record<string, unknown> | undefined;

      switch (content.kind) {
        case "text":
          text = content.text;
          break;
        case "big":
          text = content.emoji;
          break;
        case "chip":
          text = content.chip;
          break;
        case "gif":
          if (!content.gifUrl) {
            ui.showToast("Those practice GIFs can't be sent. Add a GIPHY key");
            return null;
          }
          text = content.text ?? "";
          payload = {
            url: content.gifUrl,
            title: content.gifTitle ?? "",
            ...(content.gifW && content.gifH ? { w: content.gifW, h: content.gifH } : {}),
            ...(content.gifGiphyId ? { gif_id: content.gifGiphyId } : {}),
          };
          break;
        case "sticker":
          text = "[Sticker]";
          if (content.sticker) payload = { ref: { k: content.sticker.k, v: content.sticker.v } };
          else if (content.stickerUrl)
            payload = {
              url: content.stickerUrl,
              title: content.stickerTitle ?? "",
              ...(content.stickerW && content.stickerH ? { w: content.stickerW, h: content.stickerH } : {}),
              ...(content.stickerGifId ? { gif_id: content.stickerGifId } : {}),
            };
          else return null;
          break;
        case "voice": {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            ui.showToast("Voice notes need internet. Try again when you're back online");
            return null;
          }
          ui.showToast("Sending voice note…");
          try {
            payload = await uploadVoice(content.voice);
          } catch (err) {
            toastErr(err, "Couldn't upload your voice note. Try again");
            return null;
          }
          text = "🎤 Voice note";
          break;
        }
      }

      const parentLife = replyToId ? lifeById.get(replyToId) : undefined;
      const parentRaw = parentLife ? allRaw.get(parentLife.id) : undefined;
      if (parentLife?.pending) {
        ui.showToast("Still sending that one. Reply in a moment");
        return null;
      }

      playSound("whoosh");
      try {
        let newId: string | undefined;
        if (isGist) {
          const created = await useCommentStore.getState().create({
            gist_id: scopeId,
            text,
            parent: (parentRaw as Comment | undefined) ?? null,
            kind: cKind,
            payload,
          });
          newId = created?.comment_id;
        } else {
          newId = await useSpotStore.getState().addComment(scopeId, text, (parentRaw as SpotComment | undefined) ?? null, { kind: cKind, payload });
        }
        if (content.kind === "voice" && content.voice.url?.startsWith("blob:")) URL.revokeObjectURL(content.voice.url);
        if (parentLife) ui.setOpen(parentLife.rootId, true);
        useNav.getState().setReplyTo(navKey, null);
        return newId ?? "sent";
      } catch (err) {
        toastErr(err, "Couldn't send your comment. Try again");
        return null;
      }
    },
    [scopeId, replyToId, lifeById, allRaw, isGist, navKey, ui, uploadVoice, toastErr],
  );

  const postText = useCallback(
    async (raw: string) => {
      const t = raw.trim();
      if (!t) return null;
      return isBigEmoji(t) ? post({ kind: "big", emoji: t.replace(/\s/g, "") }) : post({ kind: "text", text: t });
    },
    [post],
  );

  const retry = useCallback(() => {
    if (!scopeId) return;
    if (isGist) void useCommentStore.getState().listByGist(scopeId, {}, { force: true });
    else void useSpotStore.getState().fetchComments(scopeId);
  }, [scopeId, isGist]);

  return {
    status,
    retry,
    tops,
    repliesOf,
    threadState: (rootId) => {
      const loading = isGist ? gistThreadLoading[rootId] : spotThreadLoading[rootId];
      const error = isGist ? gistThreadError[rootId] : spotThreadError[rootId];
      return error ? "error" : loading ? "loading" : "idle";
    },
    retryThread: (rootId) => loadThread(rootId, true),
    drillTrail,
    continueThread: (id) => {
      const cur = useNav.getState().drill[navKey] ?? [];
      if (cur[cur.length - 1] !== id) useNav.getState().setDrill(navKey, [...cur, id]);
      useNav.getState().setReplyTo(navKey, null);
      const root = rootOf(id);
      ui.setOpen(id, true);
      loadThread(root);
    },
    drillBack: () => {
      useNav.getState().setDrill(navKey, (useNav.getState().drill[navKey] ?? []).slice(0, -1));
      useNav.getState().setReplyTo(navKey, null);
    },
    drillReset: () => {
      useNav.getState().setDrill(navKey, []);
      useNav.getState().setReplyTo(navKey, null);
    },
    total,
    pinned,
    loadingMore: loadingMoreG,
    hasMore: hasMoreG,
    loadMore: () => {
      if (isGist && scopeId) void useCommentStore.getState().loadMoreByGist(scopeId);
    },
    viewerIsAuthor,
    gistAuthor: { name: authorInfo.avitag ?? authorInfo.name ?? "", imageUrl: authorInfo.imageUrl ?? null },
    canDelete: (c) => !c.pending && (c.mine || viewerIsAuthor || isAdmin),
    canPin: (c) => (viewerIsAuthor || isAdmin) && !c.parentId && !c.author.isGistAuthor && !c.pending,
    replyTo,
    open: new Set(Object.keys(ui.open)),
    delAsk: ui.delAsk,
    flashId: ui.flashId,
    liveIds,
    toast: ui.toast,
    showToast: ui.showToast,
    playing: ui.playing,
    speeds: ui.speeds,
    startReply,
    cancelReply: () => useNav.getState().setReplyTo(navKey, null),
    toggleThread: (rootId, on) => {
      ui.setOpen(rootId, on);
      if (on) loadThread(rootId);
    },
    like,
    pin,
    remove,
    post,
    postText,
    togglePlay: (id) => {
      const v = lifeById.get(id)?.voice;
      if (v) ui.togglePlay(id, v);
    },
    seek: (id, frac) => {
      const v = lifeById.get(id)?.voice;
      if (v) ui.seek(id, v, frac);
    },
    cycleSpeed: ui.cycleSpeed,
  };
}
