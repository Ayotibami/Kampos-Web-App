import type { CSSProperties } from "react";
import { gistColorFor } from "@/lib/brand";
import type { Comment } from "@/types";

/** Every reply thread wears ONE colour from the same palette the gist hero
 * cards and hot-post text cards use. It is picked by hashing the thread's
 * top-level comment id — "random" per thread, but the same for everybody
 * and on every reload (no flicker, no two people seeing different colours). */
export const threadColor = (rootId: string): string => gistColorFor(rootId);

/** Inline style that hands a thread's colour to everything inside it (the
 * .vine-scope rules in globals.css turn it into --vine / --vine-solid). */
export const threadStyle = (rootId: string): CSSProperties =>
  ({ "--vine-base": threadColor(rootId) }) as CSSProperties;

/** How many levels of replies show inline before "Continue thread". */
export const MAX_VINE_LEVELS = 2;

/** parent comment_id → its direct replies, oldest first (the list from the
 * backend is already oldest-first; a stable pass keeps that order). */
export function buildChildren(list: Comment[]): Map<string, Comment[]> {
  const map = new Map<string, Comment[]>();
  for (const c of list) {
    const p = c.parent_comment_id;
    if (!p) continue;
    const arr = map.get(p);
    if (arr) arr.push(c);
    else map.set(p, [c]);
  }
  return map;
}

/** Everything underneath `id`, any depth. Iterative on purpose — a thread
 * can be hundreds deep and must not blow the call stack. */
export function descendants(children: Map<string, Comment[]>, id: string): Comment[] {
  const out: Comment[] = [];
  const stack = [...(children.get(id) ?? [])].reverse();
  while (stack.length) {
    const n = stack.pop()!;
    out.push(n);
    const kids = children.get(n.comment_id);
    if (kids) for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  return out;
}

/** The reply with the most hearts under a thread, but only if it has
 * earned it (3+), so a quiet thread doesn't hand out a "top reply" badge. */
export function bestReplyId(list: Comment[]): string | null {
  let best: Comment | null = null;
  for (const c of list) {
    const n = c.reactions_count ?? 0;
    if (n >= 3 && (!best || n > (best.reactions_count ?? 0))) best = c;
  }
  return best ? best.comment_id : null;
}

/** Unique people in a list of replies (first appearance order). */
export function participants(list: Comment[], max: number): Comment[] {
  const seen = new Set<string>();
  const out: Comment[] = [];
  for (const c of list) {
    const key = c.avitag ?? c.comment_id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

export interface VineRow {
  node: Comment;
  /** 1 = direct reply to the top comment, 2 = reply to that, … */
  level: number;
  /** For columns 0..level-2: does that ancestor's trunk keep going? */
  trunks: boolean[];
  /** Does this node have a later sibling (its own elbow trunk continues)? */
  moreSiblings: boolean;
  kidsTotal: number;
  hasKids: boolean;
  /** The user folded this node's replies away. */
  folded: boolean;
  /** Replies exist but sit past the inline limit → "Continue thread". */
  atLimit: boolean;
  /** Its children are drawn directly below (so draw a trunk under its avatar). */
  showKids: boolean;
}

/** Flattens the visible part of a thread under `topId` into rows, with the
 * line geometry each row needs. Only recurses to MAX_VINE_LEVELS, so plain
 * recursion is safe here. */
export function flattenVine(
  children: Map<string, Comment[]>,
  topId: string,
  folded: Set<string>,
  maxLevels = MAX_VINE_LEVELS,
): VineRow[] {
  const rows: VineRow[] = [];
  const walk = (parentId: string, level: number, trunks: boolean[]) => {
    const kids = children.get(parentId) ?? [];
    kids.forEach((k, i) => {
      const moreSiblings = i < kids.length - 1;
      const grand = children.get(k.comment_id) ?? [];
      const isFolded = folded.has(k.comment_id);
      const atLimit = level >= maxLevels && grand.length > 0;
      const showKids = grand.length > 0 && !isFolded && !atLimit;
      rows.push({
        node: k,
        level,
        trunks,
        moreSiblings,
        kidsTotal: grand.length ? descendants(children, k.comment_id).length : 0,
        hasKids: grand.length > 0,
        folded: isFolded,
        atLimit,
        showKids,
      });
      if (showKids) walk(k.comment_id, level + 1, [...trunks, moreSiblings]);
    });
  };
  walk(topId, 1, []);
  return rows;
}

/** Display name the same way CommentBubble does it. */
export function commentName(c: Pick<Comment, "first_name" | "avitag">): string {
  return c.first_name ?? (c.avitag ? c.avitag.replace(/_?\d+$/, "") : "Someone");
}
