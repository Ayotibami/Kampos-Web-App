/**
 * Per-year look for the Replay share image. Each year gets its own colour
 * automatically (2026 is the original Kampos blue, then violet, teal, coral,
 * green, and round again), so no year ever looks like the last one and
 * nobody has to design anything by hand. Yellow stays the Kampos accent in
 * every year.
 *
 * `light` / `dark` hold only what differs from the blue palette in
 * replayImage.tsx, so blue (2026) is an empty override and cannot change.
 */
export interface ReplayYearTheme {
  name: string;
  /** Photo-less polaroid + placeholder colours. */
  heroFrom: string;
  heroTo: string;
  heroDeep: string;
  light: Record<string, string>;
  dark: Record<string, string>;
}

function make(
  name: string,
  c: { main: string; dark: string; mid: string; tint: string; tint2: string; deep: string; soft: string },
  n: {
    page: string; top: string; side: string; eyebrow: string; countBg: string; countText: string; rowBg: string;
    rowBorder: string; rowOffBg: string; rowOffText: string; rowOffBorder: string; boxOff: string;
  },
): ReplayYearTheme {
  return {
    name,
    heroFrom: c.dark,
    heroTo: c.main,
    heroDeep: c.deep,
    light: {
      panel: `linear-gradient(180deg, ${c.tint} 0%, #ffffff 150px)`,
      side: `linear-gradient(160deg, ${c.dark} 0%, ${c.mid} 100%)`,
      replay: c.main,
      groupTitle: c.main,
      countBg: c.tint2,
      countText: c.deep,
      box: c.main,
      cornerBg: c.main,
    },
    dark: {
      page: n.page,
      panel: `linear-gradient(180deg, ${n.top} 0%, ${n.page} 160px)`,
      side: `linear-gradient(165deg, ${n.side} 0%, ${n.page} 95%)`,
      eyebrow: n.eyebrow,
      groupTitle: c.soft,
      groupSub: n.eyebrow,
      countBg: n.countBg,
      countText: n.countText,
      rowBg: n.rowBg,
      rowBorder: n.rowBorder,
      rowOffBg: n.rowOffBg,
      rowOffText: n.rowOffText,
      rowOffBorder: n.rowOffBorder,
      boxOffBorder: n.boxOff,
      foot: n.eyebrow,
    },
  };
}

const BLUE: ReplayYearTheme = {
  name: "blue",
  heroFrom: "#0a49c2",
  heroTo: "#165abf",
  heroDeep: "#0e3e87",
  light: {},
  dark: {},
};

const THEMES: ReplayYearTheme[] = [
  BLUE,
  make("violet", { main: "#6d3fd1", dark: "#4f24b0", mid: "#7d52e0", tint: "#efe8ff", tint2: "#e7dcff", deep: "#3d1a8a", soft: "#c4a8ff" },
    { page: "#130a2e", top: "#1c1046", side: "#3d1a8a", eyebrow: "#b5a2e6", countBg: "#2a1a63", countText: "#e1d4ff", rowBg: "#1b1042", rowBorder: "#36257a", rowOffBg: "#130a2e", rowOffText: "#8470bd", rowOffBorder: "#2a1c63", boxOff: "#4a3a8f" }),
  make("teal", { main: "#0e8f84", dark: "#0a6f67", mid: "#17a89b", tint: "#e0f6f3", tint2: "#d3f0ec", deep: "#075a53", soft: "#7fe3d8" },
    { page: "#04201e", top: "#08302d", side: "#075a53", eyebrow: "#8fcdc6", countBg: "#0d3d39", countText: "#c8f3ee", rowBg: "#0a2d2a", rowBorder: "#14504b", rowOffBg: "#04201e", rowOffText: "#5f9d96", rowOffBorder: "#0f3f3b", boxOff: "#1d625c" }),
  make("coral", { main: "#d9482f", dark: "#b83420", mid: "#e8604a", tint: "#ffe9e4", tint2: "#ffddd5", deep: "#8f2412", soft: "#ffab9b" },
    { page: "#2a0e08", top: "#3d1810", side: "#8f2412", eyebrow: "#e0aa9d", countBg: "#4a1d13", countText: "#ffe0d8", rowBg: "#35140c", rowBorder: "#5c2a1d", rowOffBg: "#2a0e08", rowOffText: "#a8705f", rowOffBorder: "#4a2015", boxOff: "#6e3526" }),
  make("green", { main: "#1f8a3d", dark: "#136b2c", mid: "#2ea34e", tint: "#e6f7ea", tint2: "#d7f0de", deep: "#0f5a25", soft: "#8be3a1" },
    { page: "#07200f", top: "#0c3016", side: "#1b6b30", eyebrow: "#9bd0a8", countBg: "#11431f", countText: "#d3f5dc", rowBg: "#0b2b14", rowBorder: "#19502a", rowOffBg: "#07200f", rowOffText: "#6aa678", rowOffBorder: "#123c1e", boxOff: "#226236" }),
];

/** 2026 → blue, 2027 → violet, 2028 → teal, … (any year, past or future). */
export function replayYearTheme(year: number): ReplayYearTheme {
  const i = (((year - 2026) % THEMES.length) + THEMES.length) % THEMES.length;
  return THEMES[i];
}
