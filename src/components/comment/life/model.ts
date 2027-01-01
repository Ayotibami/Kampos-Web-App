/**
 * Data model + shared content for the "lively comments" UI.
 *
 * The UI only ever sees `LifeComment` — an adapter (useGistLife /
 * useSpotLife) maps the real backend comments into this shape. A comment's
 * `kind` is derived from its text where the backend has no field for it yet
 * (big emoji, word chips), and comes from the local-only store for the kinds
 * the backend can't persist yet (GIF / sticker / voice).
 */

export type LifeKind = "text" | "gif" | "sticker" | "chip" | "big" | "voice";

export interface LifeAuthor {
  name: string;
  /** @handle (the avitag) */
  handle: string;
  /** profile link, when the commenter is a real profile */
  href?: string;
  /** school + course, shown as little coloured pills (either can be missing) */
  campus?: string;
  major?: string;
  imageUrl?: string | null;
  /** this commenter is the person who posted the gist/spot */
  isGistAuthor: boolean;
}

export type StickerRef = { k: "txt" | "emo" | "bird"; v: number };

export interface LifeComment {
  id: string;
  parentId: string | null;
  /** top-level comment of the thread this lives in (itself, if top-level) */
  rootId: string;
  author: LifeAuthor;
  time: string;
  kind: LifeKind;
  /** text body, or the optional caption under a GIF */
  text?: string;
  /** demo tile id (offline fallback when there is no GIPHY key) */
  gifId?: string;
  /** real GIPHY link */
  gifUrl?: string;
  gifW?: number | null;
  gifH?: number | null;
  gifTitle?: string;
  sticker?: StickerRef;
  /** a real GIPHY sticker (transparent, animated) */
  stickerUrl?: string;
  stickerW?: number | null;
  stickerH?: number | null;
  stickerTitle?: string;
  /** one of WORD_CHIPS */
  chip?: string;
  /** only-emoji comment (1-3 emojis) */
  emoji?: string;
  voice?: { dur: number; wave: number[]; /** object URL of a recording (this device only) */ url?: string };
  likes: number;
  /** the viewer's own heart */
  liked: boolean;
  /** the gist author hearted it → shows the "Author liked" stamp */
  authorLiked: boolean;
  pinned: boolean;
  mine: boolean;
  /** still being sent (offline queue) */
  pending?: boolean;
  /** top-level only: replies at every depth underneath */
  replyCount: number;
  /** a reply to someone other than the thread's starter → who (shown small) */
  replyingTo?: string;
  /** lives only on this device (GIF / sticker / voice until the backend stores them) */
  local?: boolean;
}

/* ---------- colours ---------- */

const AVATAR_COLOURS = ["#165abf", "#d9531e", "#14825a", "#6d5bd0", "#c94f7c", "#9a6b00"];
export function avatarColour(name: string): string {
  return AVATAR_COLOURS[(name.charCodeAt(0) + name.length) % AVATAR_COLOURS.length];
}

/* ---------- quick chips ---------- */

/** The exact labels the owner chose, in this order. */
export const CHIPS = ["Chai", "Omo", "Na wa o", "God abeg", "😂", "❤️", "😭", "Sharp", "Oya na"] as const;
/** The word chips — these render as colourful stickers when a comment is exactly one of them. */
export const WORD_CHIPS = ["Chai", "Omo", "Na wa o", "God abeg", "Sharp", "Oya na"] as const;
const CHIP_COLOURS = ["#ff4d5e", "#f5b800", "#7c4dff", "#14b87a", "#ff8a1f", "#e0245e", "#165abf", "#00a896", "#c13cd1"];
export function chipColour(chip: string): string {
  const i = CHIPS.indexOf(chip as (typeof CHIPS)[number]);
  return CHIP_COLOURS[i < 0 ? 0 : i];
}
export function isWordChip(text: string): boolean {
  return (WORD_CHIPS as readonly string[]).includes(text);
}
/** Chips whose text is dark-on-yellow need dark text. */
export function chipDarkText(chip: string): boolean {
  return chip === "Omo";
}

/* ---------- GIFs (offline demo tiles — used only when there is no GIPHY key) ---------- */

export interface DemoGif {
  id: string;
  title: string;
  emoji: string;
  bg: string;
  anim: "dance" | "shake" | "pulse" | "bounce" | "spin" | "float" | "clap" | "flick";
  tag: string;
}

export const GIFS: DemoGif[] = [
  { id: "g1", title: "Dancing", emoji: "🕺", bg: "linear-gradient(135deg,#ff6a88,#ff99ac)", anim: "dance", tag: "naija campus" },
  { id: "g2", title: "LOL", emoji: "🤣", bg: "linear-gradient(135deg,#ffd452,#ff9d2f)", anim: "shake", tag: "reactions" },
  { id: "g3", title: "Shook", emoji: "😱", bg: "linear-gradient(135deg,#7f7fd5,#86a8e7)", anim: "pulse", tag: "reactions" },
  { id: "g4", title: "Fire", emoji: "🔥", bg: "linear-gradient(135deg,#f12711,#f5af19)", anim: "flick", tag: "trending" },
  { id: "g5", title: "Hungry", emoji: "🍛", bg: "linear-gradient(135deg,#56ab2f,#a8e063)", anim: "bounce", tag: "naija campus" },
  { id: "g6", title: "Exam stress", emoji: "📚", bg: "linear-gradient(135deg,#434343,#6b6b6b)", anim: "spin", tag: "campus" },
  { id: "g7", title: "Vibes", emoji: "🎧", bg: "linear-gradient(135deg,#8e2de2,#4a00e0)", anim: "float", tag: "trending love" },
  { id: "g8", title: "Cash", emoji: "💸", bg: "linear-gradient(135deg,#11998e,#38ef7d)", anim: "bounce", tag: "naija" },
  { id: "g9", title: "Sleepy", emoji: "😴", bg: "linear-gradient(135deg,#2c3e50,#4ca1af)", anim: "float", tag: "campus" },
  { id: "g10", title: "Clap", emoji: "👏", bg: "linear-gradient(135deg,#f7971e,#ffd200)", anim: "clap", tag: "reactions trending" },
  { id: "g11", title: "Crying", emoji: "😭", bg: "linear-gradient(135deg,#396afc,#2948ff)", anim: "shake", tag: "reactions" },
  { id: "g12", title: "In love", emoji: "😍", bg: "linear-gradient(135deg,#ee0979,#ff6a00)", anim: "pulse", tag: "love" },
];
export const gifById = (id: string | undefined) => GIFS.find((g) => g.id === id) ?? GIFS[0];

/* ---------- stickers ---------- */

export const WORD_STICKERS: Array<{ label: string; bg: string; dark?: boolean }> = [
  { label: "Chai!", bg: "#ff4d5e" },
  { label: "Omo", bg: "#f5b800", dark: true },
  { label: "Na wa o", bg: "#7c4dff" },
  { label: "God abeg", bg: "#14b87a" },
  { label: "Sharp", bg: "#165abf" },
  { label: "Oya na", bg: "#ff8a1f" },
  { label: "Respond o", bg: "#e0245e" },
];
export const EMOJI_STICKERS = ["🕺", "💃", "🔥", "💀", "😭", "🤝", "🙏", "👀", "🫡", "🥳"];
export const BIRD_MOODS = ["hype", "cry", "love", "shook"] as const;
export type BirdMood = (typeof BIRD_MOODS)[number];

/* ---------- helpers ---------- */

export function fmtDur(s: number): string {
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
}

const PICTO = /\p{Extended_Pictographic}/gu;
const EMOJI_GLUE = /\p{Extended_Pictographic}|\u200d|\ufe0f|[\u{1F3FB}-\u{1F3FF}]|\s/gu;

/**
 * "Big emoji" rule: a comment made of ONLY 1–3 emojis (nothing else) shows
 * huge. Anything with a letter/number/punctuation stays a normal comment.
 */
export function isBigEmoji(input: string): boolean {
  const t = input.trim();
  if (!t) return false;
  if (t.replace(EMOJI_GLUE, "").length > 0) return false;
  const squashed = t.replace(/\s/g, "");
  let n: number;
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<unknown> } }).Segmenter;
  if (Seg) n = Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(squashed)).length;
  else n = (squashed.match(PICTO) ?? []).length;
  return n >= 1 && n <= 3;
}

export function emojiCount(e: string): 1 | 2 | 3 {
  const n = (e.match(PICTO) ?? []).length;
  return Math.min(3, Math.max(1, n)) as 1 | 2 | 3;
}
