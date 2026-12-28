/**
 * Kampos Replay — the year-end "tick what you did this year" feature.
 *
 * Single source of truth for the checklist itself (ids, emoji, labels,
 * groups), the score tiers, and the little bits of shared logic every
 * surface needs (checklist page, feed card, shared page, share image).
 *
 * The ids are STORED on the gist (`replay.ticked`), so they are permanent:
 * never renumber or reorder an item once real replays exist, only append.
 * The backend validates against the same 1..20 range (see MAX_ITEM_ID).
 */

/** Posting unlocks once at least this many items are ticked. */
export const REPLAY_MIN_TICKS = 5;
export const REPLAY_TOTAL = 20;
export const REPLAY_PATH = "/yearchecklist";
/** What the backend stores in gist_text for a replay gist (it builds this
 * itself from the year; kept in step here for the share caption). */
export function replayGistText(year: number): string {
  return `My ${year} Kampos Replay`;
}

/** The yearly window, as the backend reports it (GET /gists/replay/status).
 * Open Dec 1 to Jan 31 Nigeria time; `year` is the Replay year that is open
 * (or, when closed, the NEXT one to open). */
export type ReplayWindow =
  | { phase: "open"; year: number; closesAt: string; daysUntilClose: number }
  | { phase: "closed"; year: number; lastYear: number; opensAt: string; daysUntilOpen: number };

/** The year whose Replay is on screen: the open one, else the last one. */
export function replayShownYear(w: ReplayWindow): number {
  return w.phase === "open" ? w.year : w.lastYear;
}

export function daysWord(n: number): string {
  return n === 1 ? "1 day" : `${n} days`;
}

export function openingDateText(w: Extract<ReplayWindow, { phase: "closed" }>): string {
  return `December 1, ${w.year}`;
}

export interface ReplayItem {
  id: number;
  emoji: string;
  label: string;
}

export interface ReplayGroup {
  key: "life" | "campus";
  title: string;
  sub: string;
  items: ReplayItem[];
}

export const REPLAY_GROUPS: ReplayGroup[] = [
  {
    key: "life",
    title: "LIFE",
    sub: "Outside class",
    items: [
      { id: 1, emoji: "🤝", label: "Made a new friend" },
      { id: 2, emoji: "📚", label: "Read a new book" },
      { id: 3, emoji: "💡", label: "Learnt a new skill" },
      { id: 4, emoji: "💰", label: "Made my own money" },
      { id: 5, emoji: "✈️", label: "Visited a new place" },
      { id: 6, emoji: "🏋️", label: "Started exercising" },
      { id: 7, emoji: "🍳", label: "Cooked a new dish" },
      { id: 8, emoji: "🎯", label: "Smashed a goal" },
      { id: 9, emoji: "❤️", label: "Helped a stranger" },
      { id: 10, emoji: "🙏", label: "Stayed grateful" },
    ],
  },
  {
    key: "campus",
    title: "CAMPUS",
    sub: "School things",
    items: [
      { id: 11, emoji: "📖", label: "Got a fave course" },
      { id: 12, emoji: "🅰️", label: "Scored an A" },
      { id: 13, emoji: "🌙", label: "Did night class (TDB)" },
      { id: 14, emoji: "⏰", label: "Missed an 8am class" },
      { id: 15, emoji: "📝", label: "Hunted past questions" },
      { id: 16, emoji: "🎤", label: "Presented in class" },
      { id: 17, emoji: "🎉", label: "Attended a dept week" },
      { id: 18, emoji: "🍛", label: "Tried caf jollof" },
      { id: 19, emoji: "👥", label: "Joined a club" },
      { id: 20, emoji: "😮‍💨", label: "Survived exam week" },
    ],
  },
];

export const REPLAY_ITEMS: ReplayItem[] = REPLAY_GROUPS.flatMap((g) => g.items);
export const REPLAY_ITEM_BY_ID = new Map(REPLAY_ITEMS.map((i) => [i.id, i]));
export const MAX_ITEM_ID = REPLAY_ITEMS.length;

/** What a replay gist carries (the backend's `replay` field on a gist). */
export interface ReplayData {
  year: number;
  /** Item ids the poster ticked, ascending, no duplicates. */
  ticked: number[];
  /** ticked.length — sent by the backend so list views never recount. */
  score: number;
}

export type ReplayTier = "Quiet year" | "Solid year" | "Big year" | "Legend";

export function replayTier(score: number): ReplayTier | "Let's go" {
  if (score <= 0) return "Let's go";
  if (score < 7) return "Quiet year";
  if (score < 13) return "Solid year";
  if (score < 18) return "Big year";
  return "Legend";
}

/** Cleans anything a gist's `replay` field might hold into a safe
 * ReplayData, or null — never trust the shape of data that came over the
 * wire (an older backend simply has no such field). */
export function parseReplay(raw: unknown): ReplayData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { year?: unknown; ticked?: unknown };
  if (!Array.isArray(r.ticked)) return null;
  const ids = Array.from(
    new Set(
      r.ticked
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_ITEM_ID),
    ),
  ).sort((a, b) => a - b);
  if (ids.length === 0) return null;
  const year = Number(r.year);
  return { year: Number.isInteger(year) && year > 2000 ? year : new Date().getFullYear(), ticked: ids, score: ids.length };
}

/** The first `n` ticked items, in checklist order — what a feed card shows. */
export function firstTicked(replay: ReplayData, n: number): ReplayItem[] {
  return replay.ticked
    .map((id) => REPLAY_ITEM_BY_ID.get(id))
    .filter((i): i is ReplayItem => !!i)
    .slice(0, n);
}

// ---- guest → signup → checklist hand-off ---------------------------------
// A stranger who lands on a shared replay and taps "Tick my Replay" has to
// sign up first, and signup always ends at /feed. This flag is how the feed
// knows to carry them on to the checklist exactly once.
const INTENT_KEY = "kampos-replay-intent";

export function markReplayIntent(): void {
  try {
    window.localStorage.setItem(INTENT_KEY, String(Date.now()));
  } catch {
    /* storage unavailable — they can still reach it from the feed banner */
  }
}

/** True once, then cleared. Expires after a day so a stale flag never
 * hijacks a visit weeks later. */
export function consumeReplayIntent(): boolean {
  try {
    const raw = window.localStorage.getItem(INTENT_KEY);
    if (!raw) return false;
    window.localStorage.removeItem(INTENT_KEY);
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

// ---- the viewer's share-image look (light / dark) -------------------------
export type ReplayImageTheme = "light" | "dark";
const THEME_KEY = "kampos-replay-image-theme";

export function readImageTheme(): ReplayImageTheme {
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function saveImageTheme(theme: ReplayImageTheme): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
}

export function replayImageUrl(gistId: string, theme: ReplayImageTheme, download = false): string {
  const q = new URLSearchParams({ theme });
  if (download) q.set("download", "1");
  return `/api/og/${encodeURIComponent(gistId)}?${q.toString()}`;
}
