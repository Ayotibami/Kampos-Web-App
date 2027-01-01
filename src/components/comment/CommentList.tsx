"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Heart, RefreshCw, DeleteIconFill, ArrowLeft } from "@/components/ui/icons";
import { Illustration } from "@/components/brand/illustrations";
import { Avatar } from "@/components/ui/Avatar";
import { CommentBody } from "./CommentBody";
import { GistReplyVine, FaceStack } from "./ReplyVine";
import { buildChildren, commentName, descendants, participants, threadStyle } from "@/lib/commentTree";
import { useCommentStore, findComment, rootIdOf } from "@/stores/commentStore";
import { useAuthStore, useIsAdmin } from "@/stores/authStore";
import { requireAuth } from "@/lib/requireAuth";
import { timeAgo } from "@/lib/format";
import { playSound } from "@/lib/sounds";
import { apiErrorMessage } from "@/lib/api";
import { ConfirmModal, ErrorModal } from "@/components/ui/FeedbackModal";
import type { Comment, Gist } from "@/types";

/**
 * Loading placeholder shaped like a real comment bubble (tail, avatar,
 * name/handle, time/course, body lines) so the list previews "comments are
 * coming" instead of generic pulsing blocks.
 */
/** Exported so route-level loading.tsx files (feed, profile) can build a
 * pixel-matching CommentPanel skeleton without duplicating this markup —
 * see CommentPanelSkeleton.tsx. */
export function CommentSkeletonItem({ short }: { short?: boolean }) {
  return (
    <li className="relative ml-3 animate-pulse">
      <svg
        className="absolute -left-3 top-0 h-4 w-3 text-surface-2 dark:text-[#2B3B5A]"
        viewBox="0 0 12 16"
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path d="M12 0H0L12 16V0Z" />
      </svg>
      <div className="relative rounded-2xl rounded-tl-none bg-surface-2 p-4 dark:bg-[#2B3B5A]">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 shrink-0 rounded-full bg-black/10 dark:bg-white/15" />
            <div className="flex flex-col gap-1.5">
              <div className="h-3 w-20 rounded-full bg-black/10 dark:bg-white/15" />
              <div className="h-2.5 w-16 rounded-full bg-black/[0.06] dark:bg-white/10" />
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <div className="h-2.5 w-10 rounded-full bg-black/10 dark:bg-white/15" />
            <div className="h-2.5 w-14 rounded-full bg-black/[0.06] dark:bg-white/10" />
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <div className="h-3 w-full rounded-full bg-black/[0.06] dark:bg-white/10" />
          {!short && <div className="h-3 w-3/4 rounded-full bg-black/[0.06] dark:bg-white/10" />}
        </div>
      </div>
    </li>
  );
}

/**
 * One comment bubble — its own component (not inline in the .map) so it can
 * own its entrance animation without replaying it on unrelated re-renders:
 * framer-motion's `initial` only plays once per mounted instance, keyed by
 * `comment.comment_id`, so an already-visible bubble never re-animates just
 * because e.g. another comment arrived elsewhere in the list.
 */
function CommentBubble({
  comment: c,
  index,
  highlighted,
  onReact,
  onDelete,
  onReply,
  children,
}: {
  comment: Comment;
  /** Position in the currently-loaded list — staggers the entrance so a
   * freshly-loaded thread pops in bubble by bubble instead of all at once.
   * Capped below so a long list (or one appended via load-more) doesn't
   * queue up a multi-second wait before the last items show. */
  index: number;
  /** True for ~2.5s right after arriving via a live WS broadcast (not your
   * own post) — a brief highlight distinct from the entrance animation
   * every new bubble gets regardless of source. */
  highlighted: boolean;
  onReact: () => void;
  /** Resolves/rejects with the real delete outcome — CommentList's own
   * handleCommentDelete does the actual store call and surfaces a failure
   * through its shared ErrorModal; this bubble only needs to know whether
   * to stop its own spinner and close its own confirm modal. */
  onDelete: () => Promise<void>;
  /** Tapping "Reply" under the bubble. */
  onReply?: () => void;
  /** Rendered under the bubble inside the same row — the replies pill/vine. */
  children?: React.ReactNode;
}) {
  const reacted = !!c.my_reaction;
  const avitag = useAuthStore((s) => s.avitag);
  const isOwn = c.avitag === avitag;
  const isAdmin = useIsAdmin();
  // Deleting a not-yet-synced comment isn't a supported flow (there's
  // nothing on the server yet for DELETE /comments/:id to find) — same
  // "offline-" id convention buildOfflineComment/handleCommentReact below
  // already use to spot one.
  const canDelete = (isOwn || isAdmin) && !c.comment_id.startsWith("offline-");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const displayName = c.first_name ?? null;

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete();
      setShowDeleteConfirm(false);
    } catch {
      // Failure is surfaced by CommentList's own shared ErrorModal — just
      // stop spinning and leave the confirm modal open so the admin/author
      // can see the error behind it and retry or cancel.
    } finally {
      setDeleting(false);
    }
  };
  // Only student profiles have campus/major — a non-student commenter (or
  // one who hasn't set these) just shows whichever piece is actually there.
  const schoolInfo = [c.major_tag, c.campus_tag].filter(Boolean).join(" ");
  return (
    <motion.li
      className="relative ml-3 rounded-2xl"
      initial={{ opacity: 0, scale: 0.92, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index * 0.05, 0.4), ease: "easeOut" }}
    >
      {/* Chat bubble tail */}
      <svg
        className="absolute -left-3 top-0 h-4 w-3 text-surface-2 dark:text-[#2B3B5A]"
        viewBox="0 0 12 16"
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path d="M12 0H0L12 16V0Z" />
      </svg>

      <motion.div
        className="relative rounded-2xl rounded-tl-none bg-surface-2 p-4 text-ink shadow-sm dark:bg-[#2B3B5A] dark:text-white"
        animate={highlighted ? { backgroundColor: "var(--color-brand-tint)" } : {}}
        transition={{ duration: 0.8 }}
      >
        {/* Header row */}
        <div className="flex items-start justify-between">
          {/* Left side: Avatar + Names → the commenter's profile (falls back
              to a plain, non-clickable version for the rare case a comment
              has no avitag at all). */}
          {c.avitag ? (
            <Link href={`/${c.avitag}`} className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-light">
                <Avatar src={c.image_url} />
              </div>
              <div className="flex flex-col">
                <span className="flex items-center gap-1.5 font-nunito text-sm font-semibold">
                  {displayName ?? c.avitag.replace(/_?\d+$/, "")}
                  {isOwn && (
                    <span className="shrink-0 rounded-full bg-brand/10 px-1.5 py-0.5 font-nunito text-[10px] font-bold leading-none text-brand">
                      You
                    </span>
                  )}
                </span>
                <span className="font-nunito text-xs text-muted dark:text-white/70">{c.avitag}</span>
              </div>
            </Link>
          ) : (
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-light">
                <Avatar src={c.image_url} />
              </div>
              <div className="flex flex-col">
                <span className="font-nunito text-sm font-semibold">{displayName ?? "Fola_shade"}</span>
                <span className="font-nunito text-xs text-muted dark:text-white/70">someone</span>
              </div>
            </div>
          )}

          {/* Right side: Time + Major Campus */}
          <div className="flex flex-col items-end">
            <span className="font-nunito text-xs text-ink/80 dark:text-white/90">{timeAgo(c.commented_at)}</span>
            {schoolInfo && (
              <span className="mt-1 font-nunito text-xs uppercase tracking-wide text-muted dark:text-white/70">
                {schoolInfo}
              </span>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="mt-4">
          <CommentBody text={c.text} />
        </div>

        {/* Bottom row — React on the left (a lighter single tap-to-like
            than the gist's full 5-emoji row; tapping toggles it on/off, see
            handleCommentReact), Delete on the right when this bubble is
            either the viewer's own comment or the viewer is an admin
            moderating someone else's. Icon-only, same compact footprint as
            the heart, rather than a separate "..." menu — this bubble only
            ever has these two actions, so a popup menu would be more
            chrome than the content needs. */}
        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            onClick={onReact}
            aria-label={reacted ? "Remove reaction" : "React"}
            className="flex items-center gap-1 rounded-full py-0.5 pr-1 transition active:scale-90"
          >
            <motion.span
              className="flex"
              animate={reacted ? { scale: [1, 1.3, 1] } : {}}
              transition={{ duration: 0.3 }}
            >
              <Heart
                fill={reacted ? "currentColor" : "none"}
                className={`h-[18px] w-[18px] transition ${
                  reacted ? "text-brand" : "text-muted dark:text-white/60"
                }`}
              />
            </motion.span>
            {!!c.reactions_count && (
              <span
                className={`font-nunito text-xs ${
                  reacted ? "text-brand" : "text-muted dark:text-white/60"
                }`}
              >
                {c.reactions_count}
              </span>
            )}
          </button>

          {onReply && !c.comment_id.startsWith("offline-") && (
            <button
              type="button"
              onClick={onReply}
              className="mr-auto ml-3 rounded-full px-2 py-1 font-nunito text-xs font-bold text-muted transition hover:text-brand active:scale-95 dark:text-white/60"
            >
              Respond o
            </button>
          )}

          {canDelete && (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              aria-label="Delete comment"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-danger transition hover:bg-danger/10 active:scale-90"
            >
              <DeleteIconFill className="h-4 w-4" />
            </button>
          )}
        </div>
      </motion.div>

      {children}

      {canDelete && (
        <ConfirmModal
          open={showDeleteConfirm}
          onClose={() => (deleting ? undefined : setShowDeleteConfirm(false))}
          onConfirm={handleConfirmDelete}
          loading={deleting}
          title={isOwn ? "Delete your comment?" : `Delete ${c.avitag ? `${c.avitag}'s` : "this"} comment?`}
          message={
            (c.reply_count ?? 0) > 0
              ? `This also deletes its ${c.reply_count} ${c.reply_count === 1 ? "reply" : "replies"}. This can't be undone.`
              : isOwn
                ? "This can't be undone."
                : "This can't be undone — you're deleting this as an admin."
          }
          confirmLabel="Delete"
          icon={<DeleteIconFill size={26} weight="fill" />}
        />
      )}
    </motion.li>
  );
}

/**
 * The scrollable comment thread alone — skeleton/error/empty states, real
 * bubbles, tap-to-like, infinite scroll — pulled out of CommentPanel so the
 * exact same rendering can also power CommentSheet's mobile bottom sheet
 * instead of a separate, simplified re-implementation drifting out of sync
 * with the real desktop panel over time.
 */
export function CommentList({
  gist,
  className = "",
  scrollable = true,
}: {
  gist: Gist | undefined;
  className?: string;
  /** False for a page that already scrolls as a whole (the gist detail
   * page's comments-at-the-bottom layout) — drops the internal
   * `flex-1 overflow-y-auto` sizing (built for a bounded sidebar/sheet
   * parent) in favor of plain natural-flow block sizing, and swaps the
   * onScroll-based "near the bottom, load more" trigger for an
   * IntersectionObserver watching the actual viewport instead of this
   * element's own (nonexistent) scroll container. */
  scrollable?: boolean;
}) {
  const {
    itemsByGist,
    errorByGist,
    loadingMoreByGist,
    hasMoreByGist,
    recentlyLiveIds,
    repliesByRoot,
    drillByGist,
    listByGist,
    loadMoreByGist,
    reactComment,
    unreactComment,
    remove,
    loadThread,
    setReplyTo,
    drillInto,
    drillBack,
    resetThreadUi,
  } = useCommentStore();
  const rootRef = useRef<HTMLDivElement>(null);
  // Top-level comments whose replies are open (vine showing).
  const [openThreads, setOpenThreads] = useState<Set<string>>(() => new Set());
  const gistIdForUi = gist?.gist_id;
  const drill = (gistIdForUi && drillByGist[gistIdForUi]) || [];
  const drilledTop = gistIdForUi && drill.length ? findComment({ itemsByGist, repliesByRoot }, gistIdForUi, drill[drill.length - 1]) : undefined;
  const sentinelRef = useRef<HTMLLIElement>(null);
  // Shared error surface for both react and delete failures below — both
  // are just "something went wrong, tell the viewer" cases for this list.
  const [actionError, setActionError] = useState<string>();

  const items: Comment[] = (gist?.gist_id && itemsByGist[gist.gist_id]) || [];
  const cached = !!(gist?.gist_id && itemsByGist[gist.gist_id]);
  // A real fetch failure, not just "hasn't loaded yet" — only meaningful
  // while genuinely uncached; a later successful retry replaces `cached`
  // with real data, at which point this gist's stale error flag no longer
  // applies even if it hasn't been explicitly cleared yet.
  const hasError = !cached && !!(gist?.gist_id && errorByGist[gist.gist_id]);
  // Deliberately NOT keyed off loadingByGist: that flag only flips to true
  // inside the effect below, one render after a gist switch — checking it
  // here would leave a one-frame gap (not cached yet, not "loading" yet)
  // where this reads as "confirmed zero comments" and flashes the empty
  // state before the skeleton catches up. `!cached` alone has no such gap —
  // it's already correct on the very first render after switching gists.
  // Excludes `hasError` so a failed fetch stops the skeleton instead of
  // spinning forever — it gets its own distinct retry state instead.
  const showSkeleton = (!gist?.gist_id || !cached) && !hasError;

  useEffect(() => {
    // listByGist itself no-ops (returns the cached array) if this gist's
    // comments are already cached — from an earlier visit or a background
    // prefetch — so this is cheap to call on every gist switch.
    if (gist?.gist_id) {
      listByGist(gist.gist_id).catch(() => {});
    }
  }, [gist?.gist_id, listByGist]);

  // Leaving a gist (or closing the sheet) drops its drill-down + reply target,
  // so the next visit starts from the plain list again.
  useEffect(() => {
    if (!gistIdForUi) return;
    return () => resetThreadUi(gistIdForUi);
  }, [gistIdForUi, resetThreadUi]);

  // Drilled into a comment that no longer exists (deleted) → step out.
  useEffect(() => {
    if (gistIdForUi && drill.length && !drilledTop) resetThreadUi(gistIdForUi);
  }, [gistIdForUi, drill.length, drilledTop, resetThreadUi]);

  // Drilled view needs that comment's thread; and jump to the top when the
  // drill level changes so the pinned comment is what you see first.
  const drilledRoot = drilledTop ? rootIdOf(drilledTop) : undefined;
  useEffect(() => {
    if (drilledRoot) void loadThread(drilledRoot);
  }, [drilledRoot, loadThread]);
  useEffect(() => {
    if (scrollable) rootRef.current?.scrollTo({ top: 0 });
    else rootRef.current?.scrollIntoView({ block: "start" });
  }, [drill.length, scrollable]);

  // Non-scrollable mode has no internal scroll container for the onScroll
  // handler below to listen on, so pagination instead watches a sentinel
  // row against the real viewport — same "fetch before someone actually
  // hits the end" intent, just triggered by the page's own scroll instead.
  useEffect(() => {
    if (scrollable) return;
    const gistId = gist?.gist_id;
    const el = sentinelRef.current;
    if (!gistId || !el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void loadMoreByGist(gistId);
      },
      { rootMargin: "150px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollable, gist?.gist_id, loadMoreByGist, items.length]);

  const handleCommentReact = async (commentId: string, gistId: string, alreadyReacted: boolean) => {
    if (!requireAuth("react to comments")) return;
    // Same reasoning as GistCard's isPending guard on an offline-created
    // gist: this comment doesn't have a real id on the server yet (it's a
    // placeholder rebuilt from the offline queue — see commentStore's
    // buildOfflineComment), so a reaction against it right now would just
    // 404 against an id that doesn't exist anywhere but this tab.
    if (commentId.startsWith("offline-")) {
      setActionError("Still sending this comment — you can react to it once it's back online and synced.");
      return;
    }
    try {
      if (alreadyReacted) await unreactComment(commentId, gistId);
      else {
        // Fires immediately, before the await — reactComment's own
        // optimistic update happens synchronously the instant it's called
        // too, so this plays right alongside the tap, not after the
        // network round trip inside reactComment resolves.
        playSound("pop");
        await reactComment(commentId, gistId, "LOVE");
      }
    } catch (err) {
      setActionError(apiErrorMessage(err, "Failed to react — try again"));
    }
  };

  // commentStore's own remove() already sets its own store-level `error`
  // and rethrows on failure — caught here purely to surface it through
  // this list's shared ErrorModal and let it propagate back up to the
  // calling CommentBubble too, so its confirm modal knows to stop
  // spinning (and stay open) rather than silently closing on a failure.
  const handleCommentDelete = async (commentId: string, gistId: string) => {
    // commentStore.remove() now removes the bubble optimistically (and
    // rolls back on failure), so the sound can fire right here, alongside
    // that instant removal, instead of waiting for the network.
    playSound("delete");
    try {
      await remove(commentId, gistId);
    } catch (err) {
      setActionError(apiErrorMessage(err, "Failed to delete comment"));
      throw err;
    }
  };

  const openThread = (c: Comment) => {
    setOpenThreads((prev) => new Set(prev).add(c.comment_id));
    void loadThread(rootIdOf(c));
  };
  const closeThread = (id: string) =>
    setOpenThreads((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  // Reply to a top-level comment or the pinned comment: aim the composer at
  // it (and make sure its replies are showing).
  const startReply = (c: Comment) => {
    if (!gist?.gist_id) return;
    if (!requireAuth("reply to comments")) return;
    if (c.comment_id.startsWith("offline-")) return;
    setReplyTo(gist.gist_id, c);
    if (!c.parent_comment_id && !(drill.length > 0)) openThread(c);
  };
  // Reply to a card inside the vine. At the last inline level the answer
  // would vanish behind "Continue thread", so open that thread instead.
  const replyToNode = (c: Comment, atLimit: boolean) => {
    if (!gist?.gist_id) return;
    if (!requireAuth("reply to comments")) return;
    if (atLimit) drillInto(gist.gist_id, c.comment_id);
    else setReplyTo(gist.gist_id, c);
  };
  const vineHandlers = (g: string) => ({
    onReact: (c: Comment) => void handleCommentReact(c.comment_id, g, !!c.my_reaction),
    onReply: replyToNode,
    onDelete: (c: Comment) => handleCommentDelete(c.comment_id, g),
    onContinue: (c: Comment) => drillInto(g, c.comment_id),
  });

  // h-full on the empty/error states below only works while this root is
  // itself a bounded flex child (the sidebar/sheet case) — in natural-flow
  // mode there's no ancestor height for h-full to resolve against, so it
  // collapses to 0 and the state renders invisible. min-h-[Npx] gives it
  // real height either way.
  const emptyStateSizing = scrollable ? "h-full" : "min-h-[200px]";

  return (
    <div
      ref={rootRef}
      className={
        scrollable
          ? `min-h-0 flex-1 overflow-y-auto no-scrollbar ${className}`
          : `${className}`
      }
      onScroll={
        scrollable
          ? (e) => {
              const gistId = gist?.gist_id;
              if (!gistId) return;
              const el = e.currentTarget;
              // Within ~150px of the bottom — fetch the next page before
              // someone actually hits the end, not after.
              if (el.scrollHeight - el.scrollTop - el.clientHeight < 150) {
                void loadMoreByGist(gistId);
              }
            }
          : undefined
      }
    >
      <ErrorModal open={!!actionError} onClose={() => setActionError(undefined)} message={actionError} />
      {showSkeleton ? (
        <ul className="space-y-4 py-4 pr-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <CommentSkeletonItem key={i} short={i % 2 === 1} />
          ))}
        </ul>
      ) : hasError ? (
        <div className={`flex ${emptyStateSizing} flex-col items-center justify-center gap-3 text-center`}>
          <RefreshCw className="h-8 w-8 text-muted" />
          <p className="font-nunito text-sm font-semibold text-muted dark:text-white/80">
            Abeg we no fit load comments — check your connection.
          </p>
          <button
            type="button"
            onClick={() => gist?.gist_id && listByGist(gist.gist_id, {}, { force: true })}
            className="rounded-full bg-brand px-4 py-1.5 font-nunito text-sm font-semibold text-white transition hover:bg-brand-dark"
          >
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className={`flex ${emptyStateSizing} flex-col items-center justify-center gap-3 text-center`}>
          <Illustration name="Commentmodal" className="h-28 w-auto opacity-80" />
          <p className="font-nunito text-sm font-semibold text-muted dark:text-white/80">
            Nobody don talk yet, Talk your own na!
          </p>
        </div>
      ) : drilledTop && gist?.gist_id ? (
        <div className="py-3 pr-2">
          {/* Where am I? Back + a trail of who's been opened. */}
          <div className="vine-scope mb-3 flex flex-wrap items-center gap-1.5 font-nunito text-xs" style={threadStyle(rootIdOf(drilledTop))}>
            <button
              type="button"
              onClick={() => drillBack(gist.gist_id)}
              aria-label="Back"
              className="-ml-1 flex h-9 w-9 items-center justify-center rounded-full text-ink transition hover:bg-black/5 active:scale-90 dark:text-white dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => resetThreadUi(gist.gist_id)} className="font-semibold text-muted dark:text-white/70">
              Comments
            </button>
            {drill.map((id) => {
              const n = findComment({ itemsByGist, repliesByRoot }, gist.gist_id, id);
              return (
                <span key={id} className="flex items-center gap-1.5">
                  <span className="text-muted dark:text-white/50">›</span>
                  <span className="vine-soft rounded-full px-2.5 py-0.5 font-bold">{n ? commentName(n) : "…"}</span>
                </span>
              );
            })}
          </div>
          <ul className="vine-scope" style={threadStyle(rootIdOf(drilledTop))}>
            <CommentBubble
              key={drilledTop.comment_id}
              comment={drilledTop}
              index={0}
              highlighted={false}
              onReact={() => handleCommentReact(drilledTop.comment_id, gist.gist_id, !!drilledTop.my_reaction)}
              onDelete={() => handleCommentDelete(drilledTop.comment_id, gist.gist_id)}
              onReply={() => startReply(drilledTop)}
            >
              <GistReplyVine
                topId={drilledTop.comment_id}
                topAuthor={drilledTop.avitag}
                rootId={rootIdOf(drilledTop)}
                {...vineHandlers(gist.gist_id)}
              />
            </CommentBubble>
          </ul>
        </div>
      ) : (
        <ul className="space-y-4 py-4 pr-2">
          {items.map((c, i) => {
            const gid = gist?.gist_id;
            const thread = repliesByRoot[c.comment_id];
            const total = thread ? thread.length : (c.reply_count ?? 0);
            const open = openThreads.has(c.comment_id);
            return (
              <CommentBubble
                key={c.comment_id}
                comment={c}
                index={i}
                highlighted={!!recentlyLiveIds[c.comment_id]}
                onReact={() => gid && handleCommentReact(c.comment_id, gid, !!c.my_reaction)}
                onDelete={() => (gid ? handleCommentDelete(c.comment_id, gid) : Promise.reject(new Error("Missing gist")))}
                onReply={() => startReply(c)}
              >
                <div className="vine-scope" style={threadStyle(c.comment_id)}>
                {gid && total > 0 && !open && (
                  <button
                    type="button"
                    onClick={() => openThread(c)}
                    className="vine-soft mt-2 ml-1 flex items-center gap-2 rounded-full py-1.5 pl-3 pr-3.5 font-nunito text-xs font-extrabold transition active:scale-95"
                  >
                    {thread && (
                      <FaceStack
                        people={participants(descendants(buildChildren(thread), c.comment_id), 3)}
                        ring="var(--color-surface-2)"
                      />
                    )}
                    {total} {total === 1 ? "reply" : "replies"}
                  </button>
                )}
                {gid && open && (
                  <>
                    <GistReplyVine
                      topId={c.comment_id}
                      topAuthor={c.avitag}
                      rootId={c.comment_id}
                      {...vineHandlers(gid)}
                    />
                    <button
                      type="button"
                      onClick={() => closeThread(c.comment_id)}
                      style={{ color: "var(--vine)" }}
                      className="mt-1 ml-1 rounded-full px-2 py-1.5 font-nunito text-xs font-bold"
                    >
                      Hide replies
                    </button>
                  </>
                )}
                </div>
              </CommentBubble>
            );
          })}
          {gist?.gist_id && loadingMoreByGist[gist.gist_id] && (
            <li className="flex justify-center py-2">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
            </li>
          )}
          {!scrollable && gist?.gist_id && hasMoreByGist[gist.gist_id] !== false && (
            <li ref={sentinelRef} aria-hidden className="h-px" />
          )}
        </ul>
      )}
    </div>
  );
}
