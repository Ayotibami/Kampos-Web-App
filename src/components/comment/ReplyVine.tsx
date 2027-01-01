"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { Heart, DeleteIconFill, ArrowRight } from "@/components/ui/icons";
import { Avatar } from "@/components/ui/Avatar";
import { ConfirmModal } from "@/components/ui/FeedbackModal";
import { CommentBody } from "./CommentBody";
import { useCommentStore } from "@/stores/commentStore";
import { useAuthStore, useIsAdmin } from "@/stores/authStore";
import { timeAgo } from "@/lib/format";
import {
  MAX_VINE_LEVELS,
  bestReplyId,
  buildChildren,
  commentName,
  descendants,
  flattenVine,
  participants,
  type VineRow,
} from "@/lib/commentTree";
import type { Comment } from "@/types";

const plural = (n: number) => `${n} ${n === 1 ? "reply" : "replies"}`;

/** Small overlapping faces — who is in this thread. */
export function FaceStack({ people, ring }: { people: Comment[]; ring: string }) {
  return (
    <span className="flex pl-1.5">
      {people.map((p) => (
        <span
          key={p.avitag ?? p.comment_id}
          className="-ml-1.5 h-5 w-5 overflow-hidden rounded-full"
          style={{ boxShadow: `0 0 0 2px ${ring}` }}
        >
          <Avatar src={p.image_url} />
        </span>
      ))}
    </span>
  );
}

/** One compact reply card with its vine gutters on the left. */
function VineNode({
  row,
  topAuthor,
  isBest,
  highlighted,
  onReact,
  onReply,
  onDelete,
  onToggle,
  onContinue,
  people,
  index,
}: {
  index: number;
  row: VineRow;
  topAuthor: string | undefined;
  isBest: boolean;
  highlighted: boolean;
  onReact: () => void;
  onReply: () => void;
  onDelete: () => Promise<void>;
  onToggle: () => void;
  onContinue: () => void;
  people: Comment[];
}) {
  const c = row.node;
  const myAvitag = useAuthStore((s) => s.avitag);
  const isAdmin = useIsAdmin();
  const isOwn = !!c.avitag && c.avitag === myAvitag;
  const pending = c.comment_id.startsWith("offline-");
  const canDelete = (isOwn || isAdmin) && !pending;
  const isOp = !!c.avitag && c.avitag === topAuthor;
  const reacted = !!c.my_reaction;
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const name = commentName(c);
  // One colour for the whole thread (set by the wrapper as --vine).
  const ring = "var(--vine)";
  const elbow = "var(--vine)";
  // The signature moment: the vine GROWS. The branch line draws down into
  // place, the elbow curls out, then the avatar springs in with a colour
  // ripple — each card a beat after the one before, so opening a thread
  // (or sending a reply) feels like a plant sprouting.
  const calm = useReducedMotion();
  const d = calm ? 0 : Math.min(index * 0.09, 0.55);
  const grow = (delay: number, dur = 0.28) => (calm ? { duration: 0 } : { duration: dur, delay: d + delay, ease: "easeOut" as const });

  const doDelete = async () => {
    setDeleting(true);
    try {
      await onDelete();
      setConfirm(false);
    } catch {
      // The shared ErrorModal in CommentList shows the reason; stay open.
    } finally {
      setDeleting(false);
    }
  };

  return (
    <motion.li
      className="flex"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: calm ? 0 : 0.25, delay: d + 0.12, ease: "easeOut" }}
    >
      {/* Gutters: one 28px column per ancestor level. Straight trunks for the
          ancestors that still have more to come, then this node's own elbow. */}
      {row.trunks.map((more, i) => (
        <div key={i} className="relative w-7 shrink-0" aria-hidden>
          {more && (
            <motion.div
              className="absolute inset-y-0 left-[13px] w-0.5 origin-top"
              style={{ background: "var(--vine)" }}
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={grow(0, 0.35)}
            />
          )}
        </div>
      ))}
      <div className="relative w-7 shrink-0" aria-hidden>
        <motion.div
          className="absolute left-[13px] top-0 h-[15px] w-[15px] origin-top-left rounded-bl-[12px] border-b-2 border-l-2"
          style={{ borderColor: elbow }}
          initial={{ scaleY: 0, scaleX: 0.2 }}
          animate={{ scaleY: 1, scaleX: 1 }}
          transition={grow(0.05)}
        />
        {row.moreSiblings && (
          <motion.div
            className="absolute inset-y-0 left-[13px] w-0.5 origin-top"
            style={{ background: elbow }}
            initial={{ scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={grow(0.1, 0.35)}
          />
        )}
      </div>

      {/* Avatar column (+ a trunk down to its own replies when they're shown) */}
      <div className="relative w-7 shrink-0">
        {/* colour ripple that radiates out once as the avatar lands */}
        {!calm && (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute left-0 top-0 h-7 w-7 rounded-full"
            style={{ border: `2px solid ${ring}` }}
            initial={{ scale: 1, opacity: 0 }}
            animate={{ scale: [1, 1, 2.6], opacity: [0, 0.9, 0] }}
            transition={{ duration: 0.7, delay: d + 0.25, times: [0, 0.01, 1], ease: "easeOut" }}
          />
        )}
        <motion.div
          className="relative h-7 w-7 overflow-hidden rounded-full bg-brand-light"
          style={{ boxShadow: `0 0 0 2px var(--color-surface), 0 0 0 4px ${ring}` }}
          initial={{ scale: 0, rotate: -40 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={calm ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 14, delay: d + 0.2 }}
        >
          <Avatar src={c.image_url} />
        </motion.div>
        {row.showKids && (
          <motion.div
            className="absolute bottom-0 left-[13px] top-[34px] w-0.5 origin-top"
            style={{ background: ring }}
            aria-hidden
            initial={{ scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={grow(0.35, 0.4)}
          />
        )}
      </div>

      <div className="min-w-0 flex-1 pb-3.5 pl-2.5">
        <motion.div
          className="vine-card rounded-b-2xl rounded-tr-2xl rounded-tl-[4px] px-3 pb-2.5 pt-2 text-ink shadow-sm dark:text-white"
          animate={highlighted ? { backgroundColor: "var(--color-brand-tint)" } : {}}
          transition={{ duration: 0.8 }}
        >
          <div className="flex items-center gap-1.5">
            {c.avitag ? (
              <Link href={`/${c.avitag}`} className="truncate font-nunito text-[13.5px] font-bold">
                {name}
              </Link>
            ) : (
              <span className="truncate font-nunito text-[13.5px] font-bold">{name}</span>
            )}
            {isOp && (
              <span className="vine-soft shrink-0 rounded-md px-1.5 py-0.5 font-nunito text-[9.5px] font-extrabold uppercase leading-none tracking-wider">
                OP
              </span>
            )}
            {isOwn && (
              <span
                style={{ background: "var(--vine-solid)" }}
                className="shrink-0 rounded-md px-1.5 py-0.5 font-nunito text-[9.5px] font-extrabold uppercase leading-none tracking-wider text-white"
              >
                You
              </span>
            )}
            {isBest && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[#ffe9b8] px-1.5 py-0.5 font-nunito text-[9.5px] font-extrabold uppercase leading-none tracking-wide text-[#7a4b00]">
                <svg width="9" height="9" viewBox="0 0 24 24" fill="#e08a00" aria-hidden>
                  <path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z" />
                </svg>
                Top reply
              </span>
            )}
            <span className="ml-auto shrink-0 font-nunito text-[11.5px] text-muted dark:text-white/70">
              {pending ? "sending…" : timeAgo(c.commented_at)}
            </span>
          </div>
          <div className="mt-1">
            <CommentBody text={c.text} className="text-[14.5px]" />
          </div>
        </motion.div>

        <div className="mt-0.5 flex items-center">
          <button
            type="button"
            onClick={onReact}
            aria-label={reacted ? "Remove reaction" : "React"}
            className="flex min-h-9 items-center gap-1.5 rounded-full px-2 font-nunito text-xs font-bold text-muted transition active:scale-90 dark:text-white/60"
          >
            <motion.span className="flex" animate={reacted ? { scale: [1, 1.3, 1] } : {}} transition={{ duration: 0.3 }}>
              <Heart
                fill={reacted ? "currentColor" : "none"}
                className={`h-[18px] w-[18px] ${reacted ? "text-brand" : ""}`}
              />
            </motion.span>
            {!!c.reactions_count && <span className={reacted ? "text-brand" : ""}>{c.reactions_count}</span>}
          </button>
          {!pending && (
            <button
              type="button"
              onClick={onReply}
              className="min-h-9 rounded-full px-2 font-nunito text-xs font-bold text-muted transition hover:text-brand active:scale-95 dark:text-white/60"
            >
              Respond o
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirm(true)}
              aria-label="Delete reply"
              className="flex h-9 w-9 items-center justify-center rounded-full text-danger transition hover:bg-danger/10 active:scale-90"
            >
              <DeleteIconFill className="h-4 w-4" />
            </button>
          )}
          {row.hasKids && !row.atLimit && !row.folded && (
            <button
              type="button"
              onClick={onToggle}
              style={{ color: "var(--vine)" }}
              className="ml-auto min-h-9 rounded-full px-2 font-nunito text-xs font-bold"
            >
              Hide replies
            </button>
          )}
        </div>

        {row.folded && (
          <button
            type="button"
            onClick={onToggle}
            className="vine-soft flex items-center gap-2 rounded-full py-1.5 pl-3 pr-3.5 font-nunito text-xs font-extrabold"
          >
            <FaceStack people={people} ring="var(--color-surface)" />
            {plural(row.kidsTotal)}
          </button>
        )}
        {row.atLimit && (
          <button
            type="button"
            onClick={onContinue}
            style={{ background: "var(--vine-solid)" }}
            className="mt-1 flex items-center gap-1.5 rounded-full px-3.5 py-2 font-nunito text-xs font-extrabold text-white ring-1 ring-white/20 transition active:scale-95"
          >
            Continue thread · {row.kidsTotal}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}

        {canDelete && (
          <ConfirmModal
            open={confirm}
            onClose={() => (deleting ? undefined : setConfirm(false))}
            onConfirm={doDelete}
            loading={deleting}
            title={isOwn ? "Delete your reply?" : `Delete ${c.avitag ? `${c.avitag}'s` : "this"} reply?`}
            message={
              row.kidsTotal > 0
                ? `This also deletes the ${plural(row.kidsTotal)} under it. This can't be undone.`
                : isOwn
                  ? "This can't be undone."
                  : "This can't be undone — you're deleting this as an admin."
            }
            confirmLabel="Delete"
            icon={<DeleteIconFill size={26} weight="fill" />}
          />
        )}
      </div>
    </motion.li>
  );
}

/**
 * The replies hanging under one comment: up to MAX_VINE_LEVELS levels drawn
 * as a coloured "vine", then a "Continue thread" button that drills into the
 * rest (CommentList owns that drill-down). `topId` is the comment the vine
 * hangs from; `rootId` is the top-level comment whose thread holds it.
 */
export function ReplyVine({
  topId,
  topAuthor,
  thread,
  loading,
  failed,
  onRetry,
  liveIds,
  onReact,
  onReply,
  onDelete,
  onContinue,
}: {
  topId: string;
  topAuthor: string | undefined;
  /** The whole thread (every reply under the top-level comment), flat; undefined = not fetched yet. */
  thread: Comment[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** Replies that just arrived live (get a brief highlight). */
  liveIds?: Record<string, boolean>;
  onReact: (c: Comment) => void;
  /** `atLimit` = the card sits at the last inline level, so a reply there
   * should drill in rather than vanish behind "Continue thread". */
  onReply: (c: Comment, atLimit: boolean) => void;
  onDelete: (c: Comment) => Promise<void>;
  onContinue: (c: Comment) => void;
}) {
  const recentlyLiveIds = liveIds ?? {};
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  // The cascade (each card a beat after the last) is for opening a thread.
  // Once it has played, a freshly-sent reply should sprout straight away.
  const [cascadeDone, setCascadeDone] = useState(false);
  const hasThread = !!thread;
  useEffect(() => {
    if (!hasThread) return;
    const t = setTimeout(() => setCascadeDone(true), 900);
    return () => clearTimeout(t);
  }, [hasThread]);

  const { rows, children, best } = useMemo(() => {
    const list = thread ?? [];
    const children = buildChildren(list);
    return {
      children,
      rows: flattenVine(children, topId, folded, MAX_VINE_LEVELS),
      best: bestReplyId(descendants(children, topId)),
    };
  }, [thread, topId, folded]);

  const toggle = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (!thread) {
    return (
      <div className="ml-[22px] pt-3">
        {failed ? (
          <button
            type="button"
            onClick={onRetry}
            className="vine-soft rounded-full px-3.5 py-2 font-nunito text-xs font-bold"
          >
            Couldn&apos;t load replies — tap to retry
          </button>
        ) : (
          <div className="flex items-center gap-2 font-nunito text-xs text-muted dark:text-white/60" aria-busy={loading}>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
            Loading replies…
          </div>
        )}
      </div>
    );
  }

  if (rows.length === 0) return null;

  return (
    <ul className="ml-[22px] pt-3" data-testid="reply-vine">
      {rows.map((row, i) => (
        <VineNode
          key={row.node.comment_id}
          index={cascadeDone ? 0 : i}
          row={row}
          topAuthor={topAuthor}
          isBest={best === row.node.comment_id}
          highlighted={!!recentlyLiveIds[row.node.comment_id]}
          people={participants(descendants(children, row.node.comment_id), 3)}
          onReact={() => onReact(row.node)}
          onReply={() => onReply(row.node, row.level >= MAX_VINE_LEVELS)}
          onDelete={() => onDelete(row.node)}
          onToggle={() => toggle(row.node.comment_id)}
          onContinue={() => onContinue(row.node)}
        />
      ))}
    </ul>
  );
}

/** ReplyVine wired to the gist comment store. */
export function GistReplyVine(
  props: Omit<React.ComponentProps<typeof ReplyVine>, "thread" | "loading" | "failed" | "onRetry" | "liveIds"> & { rootId: string },
) {
  const { rootId, ...rest } = props;
  const thread = useCommentStore((s) => s.repliesByRoot[rootId]);
  const loading = useCommentStore((s) => !!s.threadLoading[rootId]);
  const failed = useCommentStore((s) => !!s.threadError[rootId]);
  const liveIds = useCommentStore((s) => s.recentlyLiveIds);
  const loadThread = useCommentStore((s) => s.loadThread);
  return (
    <ReplyVine
      {...rest}
      thread={thread}
      loading={loading}
      failed={failed}
      onRetry={() => void loadThread(rootId, { force: true })}
      liveIds={liveIds}
    />
  );
}
