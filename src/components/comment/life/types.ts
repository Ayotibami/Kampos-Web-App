import type { LifeComment, StickerRef } from "./model";

export type NewContent =
  | { kind: "text"; text: string }
  | { kind: "big"; emoji: string }
  | { kind: "chip"; chip: string }
  | { kind: "gif"; gifId?: string; gifGiphyId?: string; gifUrl?: string; gifW?: number | null; gifH?: number | null; gifTitle?: string; text?: string }
  | { kind: "sticker"; sticker?: StickerRef; stickerUrl?: string; stickerW?: number | null; stickerH?: number | null; stickerTitle?: string; stickerGifId?: string }
  | { kind: "voice"; voice: { dur: number; wave: number[]; url?: string; blob?: Blob } };

export type LifeStatus = "loading" | "error" | "empty" | "ready";

/**
 * Everything the comment UI needs — data plus actions — independent of where
 * the comments come from (gist comments, spot comments, ...). The UI
 * components only ever talk to this.
 */
export interface LifeApi {
  status: LifeStatus;
  retry(): void;
  /** top-level comments, pinned first */
  tops: LifeComment[];
  /** every reply under a top-level comment, flat, oldest first */
  repliesOf(rootId: string): LifeComment[];
  threadState(rootId: string): "idle" | "loading" | "error";
  retryThread(rootId: string): void;
  /** "Continue thread" trail: the replies opened on their own, deepest last (empty = normal list) */
  drillTrail: LifeComment[];
  continueThread(id: string): void;
  drillBack(): void;
  drillReset(): void;
  total: number;
  pinned: LifeComment | null;
  loadingMore: boolean;
  hasMore: boolean;
  loadMore(): void;

  /** who is looking */
  viewerIsAuthor: boolean;
  /** the person who posted this gist/spot (for the "author liked" stamp) */
  gistAuthor: { name: string; imageUrl?: string | null };
  canDelete(c: LifeComment): boolean;
  canPin(c: LifeComment): boolean;

  /* ui state */
  replyTo: LifeComment | null;
  open: Set<string>;
  delAsk: string | null;
  flashId: string | null;
  toast: string | null;
  showToast(msg: string): void;
  playing: { id: string; pos: number; paused: boolean } | null;
  /** comments that just arrived live from someone else (shown with a brief highlight) */
  liveIds?: Record<string, boolean>;
  speeds: Record<string, 1 | 1.5 | 2>;

  /* actions */
  startReply(id: string): void;
  cancelReply(): void;
  toggleThread(rootId: string, on: boolean): void;
  like(id: string): void;
  pin(id: string): void;
  remove(id: string): void;
  /** send a comment/reply; resolves to the new comment's id (or null if it was blocked or failed) */
  post(content: NewContent): Promise<string | null>;
  /** text box send — 1–3 emojis only becomes a big-emoji comment */
  postText(raw: string): Promise<string | null>;
  togglePlay(id: string): void;
  /** jump to a moment in a voice note (0 = start, 1 = end) */
  seek(id: string, frac: number): void;
  cycleSpeed(id: string): void;
}
