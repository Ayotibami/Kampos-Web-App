/**
 * Kampos Replay — the year-end "tick what you did this year" feature.
 *
 * Single source of truth for the checklist itself (ids, emoji, labels,
 * groups), the persona titles, and the little bits of shared logic every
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
  /** Short form: feed cards and the share image (about 24 characters max). */
  label: string;
  /** The full confession line, shown on the checklist and the full replay. */
  line: string;
}

export type ReplayGroupKey = "love" | "money" | "friends" | "hustle" | "chaos";

export interface ReplayGroup {
  key: ReplayGroupKey;
  title: string;
  sub: string;
  items: ReplayItem[];
}

export const REPLAY_GROUPS: ReplayGroup[] = [
  {
    key: "love",
    title: "LOVE",
    sub: "Matters of the heart",
    items: [
      { id: 1, emoji: "💘", label: "Caught feelings", line: "I caught feelings for someone I said wasn't my type" },
      { id: 2, emoji: "🔁", label: "Went back to my ex", line: "I went back to someone I publicly said I was done with" },
      { id: 3, emoji: "👀", label: "Stalked a page", line: "I stalked someone's page until I knew their routine" },
      { id: 4, emoji: "🧊", label: "Got friend-zoned", line: "I got friend-zoned by someone I actually liked" },
    ],
  },
  {
    key: "money",
    title: "MONEY",
    sub: "Alerts and debts",
    items: [
      { id: 5, emoji: "💸", label: "Spent what I didn't have", line: "I spent money I didn't have on things I didn't need" },
      { id: 6, emoji: "📵", label: "Dodged a debt call", line: "I borrowed money and started dodging the calls" },
      { id: 7, emoji: "🎭", label: "Broke but acting rich", line: "I pretended to be okay while my account was fighting for its life" },
      { id: 8, emoji: "🔔", label: "Alert that healed me", line: "I got an alert that changed my whole mood" },
    ],
  },
  {
    key: "friends",
    title: "FRIENDS",
    sub: "Your people",
    items: [
      { id: 9, emoji: "🗣️", label: "Friend was gossiping", line: "I found out a close friend was talking about me" },
      { id: 10, emoji: "🙈", label: "Left someone on read", line: "I ignored someone's message because I had no energy" },
      { id: 11, emoji: "🪦", label: "Let a friendship die", line: "I watched a friendship die and did nothing to save it" },
      { id: 12, emoji: "🤝", label: "Befriended my enemy", line: "I became friends with someone I first disliked" },
    ],
  },
  {
    key: "hustle",
    title: "HUSTLE",
    sub: "Grind and school",
    items: [
      { id: 13, emoji: "🛑", label: "Quit a skill in 3 days", line: "I started a new skill, got hyped for 3 days, then dropped it" },
      { id: 14, emoji: "💰", label: "Monetised a skill", line: "I made money from something I taught myself" },
      { id: 15, emoji: "🙏", label: "Submitted on faith", line: "I submitted an assignment I barely understood" },
      { id: 16, emoji: "🚀", label: "Got a big opportunity", line: "I got an opportunity I felt I wasn't qualified for" },
    ],
  },
  {
    key: "chaos",
    title: "CHAOS",
    sub: "Random life",
    items: [
      { id: 17, emoji: "📴", label: "Deleted an account", line: "I deactivated or deleted an account to rest from everybody" },
      { id: 18, emoji: "🛋️", label: "Lied I was busy", line: "I lied that I was busy because I didn't want to go out" },
      { id: 19, emoji: "🥊", label: "Won an imaginary fight", line: "I had a whole imaginary argument with someone and won" },
      { id: 20, emoji: "🤐", label: "Can't tell my parents", line: "I did something I can't tell my parents" },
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

/** The title a Replay earns: the group you ticked most. A tie, or ticking
 * nearly everything, makes you the Main Character. Worked out from the ticks
 * themselves, so it needs nothing stored and fits every Replay, old or new. */
export const REPLAY_PERSONAS: Record<ReplayGroupKey, string> = {
  love: "Lover Boy/Girl",
  money: "Financial Disaster",
  friends: "Social Butterfly",
  hustle: "Certified Hustler",
  chaos: "Walking Red Flag",
};
export const REPLAY_MAIN_CHARACTER = "Main Character";

export function replayTitle(ticked: Iterable<number>): string {
  const ids = new Set(ticked);
  if (ids.size === 0) return "Let's go";
  if (ids.size >= 18) return REPLAY_MAIN_CHARACTER;
  let best: ReplayGroupKey | null = null;
  let bestN = 0;
  let tied = false;
  for (const g of REPLAY_GROUPS) {
    const n = g.items.filter((i) => ids.has(i.id)).length;
    if (n > bestN) {
      best = g.key;
      bestN = n;
      tied = false;
    } else if (n === bestN && n > 0) {
      tied = true;
    }
  }
  if (!best || tied) return REPLAY_MAIN_CHARACTER;
  return REPLAY_PERSONAS[best];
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
