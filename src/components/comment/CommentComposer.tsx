"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { SendIconFill, X } from "@/components/ui/icons";
import { useCommentStore, findComment } from "@/stores/commentStore";
import { commentName } from "@/lib/commentTree";
import { requireAuth } from "@/lib/requireAuth";
import { LIMITS } from "@/lib/brand";
import { stripInvisibleChars, sanitizeForSubmit } from "@/lib/sanitize";
import { apiErrorMessage } from "@/lib/api";
import { playSound } from "@/lib/sounds";
import { ErrorModal } from "@/components/ui/FeedbackModal";
import { TextHighlightOverlay, measuresAsSingleLine } from "@/components/ui/TextHighlightOverlay";
import type { Gist } from "@/types";

const COMMENT_WARN_THRESHOLD = 20;
// Grows with the content (up to a sensible ceiling, then scrolls inside
// itself) instead of staying a fixed row count or freely expanding forever.
const COMPOSER_MAX_HEIGHT = 160;

/**
 * The comment-input row alone — pulled out of CommentPanel so it can also
 * render standalone. Desktop keeps the full CommentPanel (list + this) in
 * its side pane; mobile has no room for a whole scrollable thread beside
 * the gist card, so it gets just this — a compact input stacked below the
 * card instead (see FeedContent's mobile layout).
 */
/** Imperative handle for a caller that needs to focus the textarea on
 * demand, after mount — e.g. the gist detail page's "Comment" button,
 * which scrolls an already-mounted composer into view and focuses it,
 * as opposed to `autoFocus` below which only ever fires once, at mount. */
export type CommentComposerHandle = { focus: () => void };

export const CommentComposer = forwardRef<
  CommentComposerHandle,
  {
    gist: Gist | undefined;
    className?: string;
    /** Focuses the textarea the moment this mounts — used by CommentSheet,
     * which only ever mounts this while its modal is actually open, so
     * "on mount" and "sheet just opened" are the same moment. */
    autoFocus?: boolean;
  }
>(function CommentComposer({ gist, className = "", autoFocus = false }, ref) {
  const create = useCommentStore((s) => s.create);
  const setReplyTo = useCommentStore((s) => s.setReplyTo);
  // Who a send goes to: the comment you tapped Reply on, otherwise the
  // comment you've opened with "Continue thread", otherwise nobody (a plain
  // top-level comment).
  const replyTo = useCommentStore((s) => (gist?.gist_id ? s.replyToByGist[gist.gist_id] ?? null : null));
  const drilledParent = useCommentStore((s) => {
    const id = gist?.gist_id;
    const stack = id ? s.drillByGist[id] : undefined;
    return id && stack?.length ? findComment(s, id, stack[stack.length - 1]) ?? null : null;
  });
  const parent = replyTo ?? drilledParent;
  const parentName = parent ? commentName(parent) : "";
  // Keyed by gist_id, same reasoning as CommentPanel's own drafts — an
  // in-progress draft belongs to the gist it was written for, so swiping
  // to a different card shows that gist's own (possibly empty) draft
  // instead of leaking whatever was being typed for the last one.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string>();
  const text = (gist?.gist_id && drafts[gist.gist_id]) || "";
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({ focus: () => textareaRef.current?.focus() }), []);
  // Whether the draft still fits on one line — the highlight overlay (see
  // TextHighlightOverlay's own doc on why) only ever renders while this is
  // true; the instant a draft wraps, this flips false and the real
  // textarea's own plain-colored text takes back over.
  const [singleLine, setSingleLine] = useState(true);

  // Custom scroll-position indicator, replacing the native scrollbar (hidden
  // via no-scrollbar) once the grown textarea hits its ceiling and starts
  // scrolling internally.
  const [scrollThumb, setScrollThumb] = useState<{ top: number; height: number } | null>(null);
  const updateScrollThumb = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 1) {
      setScrollThumb(null);
      return;
    }
    const heightFrac = el.clientHeight / el.scrollHeight;
    const topFrac = el.scrollTop / el.scrollHeight;
    setScrollThumb({ top: topFrac * 100, height: heightFrac * 100 });
  }, []);

  useEffect(() => {
    // Only ever mounts once the sheet is actually open (Modal fully
    // unmounts its children on close, see Modal.tsx), so "on mount" and
    // "sheet just opened" are the same moment — no need to key this off
    // anything else.
    if (autoFocus) textareaRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tapping "Reply" somewhere in the list puts the cursor in the box.
  const replyToId = replyTo?.comment_id;
  useEffect(() => {
    if (replyToId) textareaRef.current?.focus();
  }, [replyToId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT)}px`;
    setSingleLine(measuresAsSingleLine(el));
    updateScrollThumb();
  }, [text, updateScrollThumb]);

  const send = async () => {
    const gistId = gist?.gist_id;
    const clean = sanitizeForSubmit(text);
    if (!clean || !gistId) return;
    if (!requireAuth("leave a comment")) return;
    // Same reasoning as GistCard's isPending guard on react/share/delete —
    // an offline-prefixed gist doesn't have a real id on the server yet,
    // so a comment queued against it now would replay later pointing at
    // an id that never existed. Queueing comments on gists that were
    // already synced is fine (handled in commentStore.create); this is
    // only about the narrower case of commenting on your own post that's
    // itself still waiting to sync.
    if (gistId.startsWith("offline-")) {
      setSendError("Still saving this gist — you can comment once it's back online and synced.");
      return;
    }
    setSending(true);
    // commentStore.create() now shows the comment optimistically (same
    // placeholder-then-reconcile pattern its offline branch always used),
    // so the sound can fire right here, alongside that instant insert,
    // instead of waiting for the network round trip. The draft itself
    // still only clears on real success below — a failed send leaves your
    // typed text intact rather than clearing it out from under you only
    // to have the bubble vanish a moment later.
    playSound("whoosh");
    try {
      await create({ gist_id: gistId, text: clean, parent });
      setDrafts((prev) => ({ ...prev, [gistId]: "" }));
      if (replyTo) setReplyTo(gistId, null);
    } catch (err) {
      // Previously silently ignored — a failed send left the draft intact
      // (fine) but gave zero indication anything had gone wrong, so it
      // just looked like nothing happened when you hit send.
      setSendError(apiErrorMessage(err, "Failed to post comment — try again"));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="shrink-0">
    {replyTo && gist?.gist_id && (
      <div className="flex items-center justify-between border-t border-line bg-brand/[0.08] pl-4 pr-1 dark:border-white/10 dark:bg-brand/20">
        <span className="truncate font-nunito text-[13px] text-ink dark:text-white">
          Responding to <span className="font-extrabold text-brand dark:text-brand-accent">{parentName}</span>
        </span>
        <button
          type="button"
          onClick={() => setReplyTo(gist.gist_id, null)}
          aria-label="Cancel reply"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted dark:text-white/70"
        >
          <X className="h-[18px] w-[18px]" />
        </button>
      </div>
    )}
    <div className={`flex gap-2 ${className}`}>
      <ErrorModal open={!!sendError} onClose={() => setSendError(undefined)} message={sendError} />
      <div className="relative flex-1">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            const gistId = gist?.gist_id;
            if (!gistId) return;
            const value = stripInvisibleChars(e.target.value).slice(0, LIMITS.comment);
            setDrafts((prev) => ({ ...prev, [gistId]: value }));
          }}
          onScroll={updateScrollThumb}
          placeholder={parent ? `Respond to ${parentName}...` : "Talk your own..."}
          disabled={!gist}
          rows={1}
          style={{ maxHeight: COMPOSER_MAX_HEIGHT }}
          className={`w-full resize-none overflow-y-auto rounded-3xl border-0 bg-[#A9C9F85C] px-4 py-3 pr-14 font-nunito text-sm outline-none transition placeholder:text-ink/50 focus:ring-2 focus:ring-brand/40 disabled:opacity-50 no-scrollbar dark:bg-white/10 dark:placeholder:text-white/40 dark:focus:bg-white/[0.14] dark:focus:ring-white/20 ${
            singleLine ? "text-transparent caret-ink dark:caret-white" : "text-ink dark:text-white"
          }`}
        />
        {/* Only ever mounted while the draft fits on one line — see
            TextHighlightOverlay's own doc on why a wrapped, multi-line
            draft falls back to the real textarea's own plain text instead
            of trying to keep this in visual sync with it. */}
        <TextHighlightOverlay
          text={text}
          overlayRef={overlayRef}
          active={singleLine}
          className="rounded-3xl px-4 py-3 pr-14 font-nunito text-sm text-ink dark:text-white"
        />
        {scrollThumb && (
          <div className="pointer-events-none absolute bottom-3 right-1.5 top-3 w-1 rounded-full bg-black/10 dark:bg-white/15">
            <div
              className="absolute w-full rounded-full bg-brand/60 dark:bg-white/50"
              style={{ top: `${scrollThumb.top}%`, height: `${scrollThumb.height}%` }}
            />
          </div>
        )}
        {LIMITS.comment - text.length <= COMMENT_WARN_THRESHOLD && (
          <span
            className="pointer-events-none absolute bottom-2.5 right-4 font-nunito text-[11px] tabular-nums"
            style={{ color: "var(--color-warning)" }}
          >
            {LIMITS.comment - text.length}
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={send}
        disabled={!text.trim() || sending || !gist}
        aria-label="Send comment"
        className={`mb-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white shadow-sm shadow-brand/30 transition hover:bg-brand-dark active:scale-95 disabled:shadow-none disabled:active:scale-100 ${
          !sending && (!text.trim() || !gist) ? "opacity-40" : ""
        }`}
      >
        {/* Two-stage moment, not a static swap: the icon actually launches
            away (like it's just been sent, diagonally up-right, the
            direction the glyph already points) and a spinning ring pops in
            right behind it to cover the wait. On completion the spinner
            shrinks back out and the icon springs back in with a little
            bounce — landing, not just reappearing. */}
        <span className="relative flex h-5 w-5 items-center justify-center">
          <AnimatePresence initial={false}>
            {sending ? (
              <motion.span
                key="spinner"
                className="absolute inset-0 flex items-center justify-center"
                initial={{ opacity: 0, scale: 0.3, rotate: -90 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.4 }}
                transition={{ type: "spring", stiffness: 420, damping: 24 }}
              >
                <motion.svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, ease: "linear", duration: 0.7 }}
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray="34 100"
                  />
                </motion.svg>
              </motion.span>
            ) : (
              <motion.span
                key="icon"
                className="absolute inset-0 flex items-center justify-center"
                initial={{ opacity: 0, scale: 0.4, x: -10, y: 10, rotate: -20 }}
                animate={{ opacity: 1, scale: 1, x: 0, y: 0, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.5, x: 14, y: -14, rotate: 20 }}
                transition={{ type: "spring", stiffness: 420, damping: 22 }}
              >
                <SendIconFill className="h-5 w-5" weight="duotone" />
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </button>
    </div>
    </div>
  );
});
