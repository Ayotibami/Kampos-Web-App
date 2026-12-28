import { REPLAY_GROUPS, REPLAY_TOTAL, type ReplayData, replayTier } from "@/lib/replay";
import { stripEmoji } from "@/lib/ogShared";
import { replayYearTheme } from "@/lib/replayTheme";
import type { Gist } from "@/types";

/**
 * The Kampos Replay share image (1200x630) — the picture WhatsApp/X show
 * for a replay link AND what "Save image" downloads. Rendered by Satori via
 * next/og, so: flexbox only (no grid), every multi-child div is
 * display:flex, and no emoji (Satori can't draw them — see ogShared's
 * stripEmoji), which is why the rows here are label + tick only.
 *
 * Two looks, same layout: "light" (white, brand blue) and "dark" (deep
 * navy, yellow accents).
 */
export const REPLAY_OG_WIDTH = 1200;
export const REPLAY_OG_HEIGHT = 630;

type Theme = "light" | "dark";

const PALETTE = {
  light: {
    page: "#ffffff",
    panel: "linear-gradient(180deg, #e6efff 0%, #ffffff 150px)",
    side: "linear-gradient(160deg, #0a49c2 0%, #1f68d0 100%)",
    eyebrow: "#6e6d72",
    heading: "#112036",
    replay: "#165abf",
    replayMarker: "#ffd45e",
    groupTitle: "#165abf",
    groupSub: "#6e6d72",
    countBg: "#e0ebfc",
    countText: "#0e3e87",
    rowBg: "#ffffff",
    rowBorder: "#e3e8f2",
    rowText: "#112036",
    rowOffBg: "#f6f8fc",
    rowOffText: "#8794ae",
    rowOffBorder: "#e3e8f2",
    box: "#165abf",
    boxTick: "#ffffff",
    boxOffBorder: "#d5ddee",
    foot: "#6e6d72",
    footStrong: "#112036",
    cornerBg: "#165abf",
    cornerText: "#ffffff",
    cornerArrow: "#ffd45e",
  },
  dark: {
    page: "#0a1230",
    panel: "linear-gradient(180deg, #0f1c4a 0%, #0a1230 160px)",
    side: "linear-gradient(165deg, #0b2f8a 0%, #0a1230 95%)",
    eyebrow: "#8ea2d4",
    heading: "#ffffff",
    replay: "#ffd45e",
    replayMarker: "transparent",
    groupTitle: "#7fc8ff",
    groupSub: "#8ea2d4",
    countBg: "#16264f",
    countText: "#cfe0ff",
    rowBg: "#111d45",
    rowBorder: "#22346b",
    rowText: "#ffffff",
    rowOffBg: "#0a1230",
    rowOffText: "#5f71a3",
    rowOffBorder: "#1d2c5c",
    box: "#ffd45e",
    boxTick: "#0b2a6b",
    boxOffBorder: "#2c3f78",
    foot: "#8ea2d4",
    footStrong: "#ffffff",
    cornerBg: "#ffd45e",
    cornerText: "#0b2a6b",
    cornerArrow: "#0b2a6b",
  },
} as const;

function Tick({ color, size }: { color: string; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function ReplayOgImage({
  gist,
  replay,
  theme,
  photoUrl,
  logoSrc,
}: {
  gist: Gist;
  replay: ReplayData;
  theme: Theme;
  photoUrl: string | null;
  /** The real Kampos mark (white bird) as a data URI. */
  logoSrc: string;
}) {
  const yt = replayYearTheme(replay.year);
  const c = { ...PALETTE[theme], ...yt[theme] } as (typeof PALETTE)[Theme];
  const ticked = new Set(replay.ticked);
  const tier = replayTier(replay.score);
  const name = stripEmoji(gist.first_name || gist.name || gist.avitag || "");
  const tags = [gist.campus_tag, gist.major_tag, gist.level ? `${gist.level}L` : null]
    .filter(Boolean)
    .map((t) => String(t).toUpperCase());

  return (
    <div style={{ width: REPLAY_OG_WIDTH, height: REPLAY_OG_HEIGHT, display: "flex", background: c.page, fontFamily: "Nunito" }}>
      {/* Left strip: brand, photo, who, score */}
      <div
        style={{
          width: 330,
          height: REPLAY_OG_HEIGHT,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "30px 28px",
          background: c.side,
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", alignSelf: "flex-start", gap: 10 }}>
          <div
            style={{
              display: "flex",
              width: 50,
              height: 50,
              borderRadius: 15,
              background: "rgba(255,255,255,0.18)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoSrc} width={50} height={50} alt="" style={{ width: 50, height: 50 }} />
          </div>
          <div style={{ display: "flex", fontSize: 27, fontWeight: 800 }}>Kampos</div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 24,
            width: 184,
            background: "#ffffff",
            borderRadius: 16,
            padding: "10px 10px 34px 10px",
            transform: "rotate(-4deg)",
            boxShadow: "0 24px 40px -14px rgba(0,0,0,0.6)",
          }}
        >
          <div style={{ display: "flex", width: 164, height: 164, borderRadius: 9, overflow: "hidden", background: photoUrl ? "#ffffff" : yt.heroDeep }}>
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} width={164} height={164} style={{ width: 164, height: 164, objectFit: "cover" }} alt="" />
            ) : (
              <div
                style={{
                  display: "flex",
                  width: 164,
                  height: 164,
                  alignItems: "center",
                  justifyContent: "center",
                  background: `linear-gradient(160deg, ${yt.heroFrom}, ${yt.heroTo})`,
                  color: "#ffd45e",
                  fontSize: 76,
                  fontWeight: 800,
                }}
              >
                {String(replay.year).slice(2)}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 22 }}>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 800, lineHeight: 1.1 }}>{name}</div>
          <div style={{ display: "flex", fontSize: 17, fontWeight: 700, opacity: 0.85, marginTop: 2 }}>@{gist.avitag}</div>
          {tags.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 10 }}>
              {tags.map((t) => (
                <div
                  key={t}
                  style={{
                    display: "flex",
                    fontSize: 13,
                    fontWeight: 800,
                    letterSpacing: 0.5,
                    padding: "4px 11px",
                    borderRadius: 999,
                    background: "rgba(255,255,255,0.18)",
                    border: "1.5px solid rgba(255,255,255,0.35)",
                  }}
                >
                  {t}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", position: "relative", marginTop: "auto", marginBottom: 20, justifyContent: "center" }}>
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              padding: "4px 28px 20px 28px",
              borderRadius: 999,
              border: "3px dashed #ffd45e",
              background: "rgba(255,255,255,0.14)",
            }}
          >
            <div style={{ display: "flex", fontSize: 56, fontWeight: 800, lineHeight: 1 }}>{replay.score}</div>
            <div style={{ display: "flex", fontSize: 22, fontWeight: 800, color: "#ffd45e", marginLeft: 6, marginBottom: 6 }}>
              / {REPLAY_TOTAL}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              position: "absolute",
              bottom: -17,
              left: 0,
              right: 0,
              justifyContent: "center",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: 19,
                fontWeight: 800,
                color: "#0b2a6b",
                background: "#ffd45e",
                padding: "5px 18px",
                borderRadius: 999,
              }}
            >
              {tier}
            </div>
          </div>
        </div>
      </div>

      {/* Right: the full checklist */}
      <div
        style={{
          flex: 1,
          height: REPLAY_OG_HEIGHT,
          display: "flex",
          flexDirection: "column",
          padding: "28px 36px 24px 36px",
          background: c.panel,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 15, fontWeight: 800, letterSpacing: 3, color: c.eyebrow }}>MY {replay.year}</div>
          <div style={{ display: "flex", alignItems: "flex-end", fontSize: 52, lineHeight: 1.05, fontWeight: 800, letterSpacing: -1.6, color: c.heading }}>
            <div style={{ display: "flex" }}>Kampos</div>
            <div
              style={{
                display: "flex",
                marginLeft: 14,
                color: c.replay,
                padding: "0 3px",
                backgroundImage: `linear-gradient(to bottom, transparent 62%, ${c.replayMarker} 62%)`,
              }}
            >
              Replay
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 18, marginTop: 14 }}>
          {REPLAY_GROUPS.map((g) => {
            const got = g.items.filter((i) => ticked.has(i.id)).length;
            return (
              <div key={g.key} style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
                  <div style={{ display: "flex", fontSize: 14, fontWeight: 800, letterSpacing: 2, color: c.groupTitle }}>{g.title}</div>
                  <div style={{ display: "flex", fontSize: 14, fontWeight: 700, color: c.groupSub, marginLeft: 8 }}>{g.sub}</div>
                  <div
                    style={{
                      display: "flex",
                      marginLeft: "auto",
                      fontSize: 13,
                      fontWeight: 800,
                      padding: "2px 10px",
                      borderRadius: 999,
                      background: c.countBg,
                      color: c.countText,
                    }}
                  >
                    {got}/{g.items.length}
                  </div>
                </div>
                {g.items.map((item) => {
                  const on = ticked.has(item.id);
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        height: 35,
                        marginBottom: 4,
                        padding: "0 9px 0 12px",
                        borderRadius: 11,
                        background: on ? c.rowBg : c.rowOffBg,
                        border: `1.5px ${on ? "solid" : "dashed"} ${on ? c.rowBorder : c.rowOffBorder}`,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          flex: 1,
                          fontSize: 16,
                          fontWeight: on ? 800 : 700,
                          color: on ? c.rowText : c.rowOffText,
                        }}
                      >
                        {item.label}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          width: 21,
                          height: 21,
                          borderRadius: 7,
                          alignItems: "center",
                          justifyContent: "center",
                          background: on ? c.box : "transparent",
                          border: on ? "none" : `2px solid ${c.boxOffBorder}`,
                        }}
                      >
                        {on ? <Tick color={c.boxTick} size={14} /> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "auto" }}>
          <div style={{ display: "flex", fontSize: 19, fontWeight: 800, color: c.foot }}>
            How many did&nbsp;<span style={{ color: c.footStrong }}>you</span>&nbsp;get?
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              height: 44,
              padding: "0 20px",
              borderRadius: 14,
              background: c.cornerBg,
              color: c.cornerText,
              fontSize: 17,
              fontWeight: 800,
            }}
          >
            <div style={{ display: "flex" }}>Replay your year on Kampos too</div>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c.cornerArrow} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 10 }}>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
