"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { env } from "@/lib/env";
import { fetchTrending, searchGiphy, type GiphyItem } from "@/lib/giphy";
import { BIRD_MOODS, EMOJI_STICKERS, GIFS, WORD_STICKERS, type StickerRef } from "./model";
import { GifTile, SearchI, StickerFace } from "./parts";

type Tab = 0 | 1 | 2;

/** What a picked GIF looks like to the composer: a demo tile id OR a real GIPHY link. */
export interface AttachGif {
  id?: string;
  /** GIPHY's own id for a real GIF */
  giphyId?: string;
  url?: string;
  title: string;
  w?: number | null;
  h?: number | null;
}

/** A GIPHY sticker picked from the Stickers tab. */
export interface PickedGiphySticker {
  giphyId: string;
  url: string;
  title: string;
  w: number | null;
  h: number | null;
}

const DEBOUNCE_MS = 400;

/** Trending (no search) or searched GIPHY results for one tab, loaded only while that tab is showing. */
function useGiphyList(kind: "gifs" | "stickers", active: boolean, q: string) {
  const live = !!env.GIPHY_API_KEY;
  const [items, setItems] = useState<GiphyItem[]>([]);
  const [loading, setLoading] = useState(live);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reqId = useRef(0);
  useEffect(() => {
    if (!live || !active) return;
    const my = ++reqId.current;
    const term = q.trim();
    const t = setTimeout(
      async () => {
        setLoading(true);
        setFailed(false);
        try {
          const res = term ? await searchGiphy(kind, term) : await fetchTrending(kind);
          if (my === reqId.current) setItems(res);
        } catch {
          if (my === reqId.current) setFailed(true);
        } finally {
          if (my === reqId.current) setLoading(false);
        }
      },
      term && attempt === 0 ? DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(t);
  }, [live, active, kind, q, attempt]);
  return { live, items, loading, failed, retry: () => setAttempt((n) => n + 1) };
}

/**
 * The half-sheet picker (slides up over the bottom ~56% of the sheet).
 * Tabs: GIF · Stickers (emoji, then GIPHY stickers) · Kampos (word stickers + Kappy).
 * GIF and GIPHY stickers = real GIPHY trending + search when
 * NEXT_PUBLIC_GIPHY_API_KEY is set; otherwise the GIF tab shows animated
 * demo tiles so it still works offline.
 */
export function Picker({
  initialTab,
  onClose,
  onPickGif,
  onPickSticker,
  onPickGiphySticker,
}: {
  initialTab: Tab;
  onClose: () => void;
  onPickGif: (g: AttachGif) => void;
  onPickSticker: (s: StickerRef) => void;
  onPickGiphySticker?: (s: PickedGiphySticker) => void;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [q, setQ] = useState("");

  const gifs = useGiphyList("gifs", tab === 0, q);
  const stk = useGiphyList("stickers", tab === 1, q);
  const live = gifs.live;

  const demo = useMemo(() => {
    const s = q.trim().toLowerCase();
    return GIFS.filter((g) => !s || g.title.toLowerCase().includes(s) || g.tag.includes(s));
  }, [q]);

  return (
    <>
      <div className="cl-dim" onClick={onClose} aria-hidden />
      <div className="cl-picker" role="dialog" aria-label="Pick a GIF or sticker">
        <div className="cl-pk-top">
          <div className="cl-pk-grab" />
          <div className="cl-pk-tabs">
            {["GIF", "Stickers", "Kampos"].map((t, i) => (
              <button
                key={t}
                type="button"
                className={tab === i ? "on" : ""}
                onClick={() => {
                  setTab(i as Tab);
                  setQ("");
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === 0 || (tab === 1 && stk.live && onPickGiphySticker) ? (
            <div className="cl-pk-s">
              <SearchI />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={tab === 0 ? "Search GIFs" : "Search stickers"}
                aria-label={tab === 0 ? "Search GIFs" : "Search stickers"}
              />
            </div>
          ) : null}
        </div>

        <div className="cl-pk-grid">
          {tab === 0 && live ? (
            gifs.failed ? (
              <div className="cl-pk-retry">
                Couldn&apos;t load GIFs 😅
                <br />
                <button type="button" onClick={gifs.retry}>
                  Try again
                </button>
              </div>
            ) : gifs.loading && gifs.items.length === 0 ? (
              Array.from({ length: 9 }, (_, i) => <div key={i} className="cl-pk-i sk" />)
            ) : gifs.items.length === 0 ? (
              <div className="cl-pk-empty">No GIFs for “{q}” 😅</div>
            ) : (
              <>
                {gifs.items.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="cl-pk-i"
                    onClick={() => onPickGif({ url: g.fullUrl, giphyId: g.id, title: g.description, w: g.width, h: g.height })}
                    aria-label={g.description || "GIF"}
                  >
                    <GifTile url={g.previewUrl} title={g.description} square />
                  </button>
                ))}
                <div className="cl-pk-pw">Powered by GIPHY</div>
              </>
            )
          ) : null}

          {tab === 0 && !live ? (
            demo.length ? (
              <>
                {demo.map((g) => (
                  <button key={g.id} type="button" className="cl-pk-i" onClick={() => onPickGif({ id: g.id, title: g.title })} aria-label={g.title}>
                    <GifTile gif={g} square />
                    <span className="ttl">{g.title}</span>
                  </button>
                ))}
                <div className="cl-pk-pw">Demo GIFs — add a GIPHY key for real ones</div>
              </>
            ) : (
              <div className="cl-pk-empty">No GIFs for “{q}” 😅</div>
            )
          ) : null}

          {tab === 1 ? (
            <>
              <div className="cl-pk-lbl">Emoji stickers</div>
              {EMOJI_STICKERS.map((_, i) => (
                <button key={i} type="button" className="cl-pk-i s" onClick={() => onPickSticker({ k: "emo", v: i })}>
                  <StickerFace sticker={{ k: "emo", v: i }} />
                </button>
              ))}
              {stk.live && onPickGiphySticker ? (
                <>
                  <div className="cl-pk-lbl">{q.trim() ? `GIPHY stickers · “${q.trim()}”` : "GIPHY stickers"}</div>
                  {stk.failed ? (
                    <div className="cl-pk-retry">
                      Couldn&apos;t load stickers 😅
                      <br />
                      <button type="button" onClick={stk.retry}>
                        Try again
                      </button>
                    </div>
                  ) : stk.loading && stk.items.length === 0 ? (
                    Array.from({ length: 6 }, (_, i) => <div key={i} className="cl-pk-i sk" />)
                  ) : stk.items.length === 0 ? (
                    <div className="cl-pk-empty">No stickers for “{q}” 😅</div>
                  ) : (
                    <>
                      {stk.items.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          className="cl-pk-i s gs"
                          onClick={() => onPickGiphySticker({ giphyId: g.id, url: g.fullUrl, title: g.description, w: g.width, h: g.height })}
                          aria-label={g.description || "Sticker"}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={g.previewUrl} alt={g.description || "Sticker"} loading="lazy" draggable={false} />
                        </button>
                      ))}
                      <div className="cl-pk-pw">Powered by GIPHY</div>
                    </>
                  )}
                </>
              ) : null}
            </>
          ) : null}

          {tab === 2 ? (
            <>
              <div className="cl-pk-lbl">Kampos words</div>
              {WORD_STICKERS.map((_, i) => (
                <button key={i} type="button" className="cl-pk-i s" onClick={() => onPickSticker({ k: "txt", v: i })}>
                  <StickerFace sticker={{ k: "txt", v: i }} />
                </button>
              ))}
              <div className="cl-pk-lbl">Kappy the bird</div>
              {BIRD_MOODS.map((_, i) => (
                <button key={i} type="button" className="cl-pk-i s" onClick={() => onPickSticker({ k: "bird", v: i })}>
                  <StickerFace sticker={{ k: "bird", v: i }} />
                </button>
              ))}
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
