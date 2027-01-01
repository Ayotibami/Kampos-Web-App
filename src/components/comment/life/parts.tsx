"use client";

import type { CSSProperties, PointerEvent, ReactNode } from "react";
import {
  BIRD_MOODS,
  EMOJI_STICKERS,
  WORD_STICKERS,
  chipColour,
  chipDarkText,
  fmtDur,
  gifById,
  type BirdMood,
  type DemoGif,
  type LifeComment,
  type StickerRef,
} from "./model";

/* ---------- icons (the exact ones from the approved demo) ---------- */

type IconProps = { className?: string; filled?: boolean };

export const HeartI = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden>
    <path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6C19 16.5 12 21 12 21z" />
  </svg>
);
export const SendI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z" />
  </svg>
);
export const MicI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <rect x="9" y="3" width="6" height="12" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);
export const PinI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6zM12 14v7" />
  </svg>
);
export const SearchI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);
export const XI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
  </svg>
);
export const BinI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
  </svg>
);
export const PlusI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const PlayI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M7 4l13 8-13 8z" />
  </svg>
);
const PauseI = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
  </svg>
);

/* ---------- GIF tile (demo: an animated emoji tile; real app: a GIPHY <img>) ---------- */

export interface GifSource {
  /** demo tile (offline) */
  gif?: DemoGif;
  /** real GIPHY image */
  url?: string;
  title?: string;
  w?: number | null;
  h?: number | null;
}

export function GifTile({ gif, url, title, w, h, square, caption }: GifSource & { square?: boolean; caption?: string }) {
  if (url) {
    const style: CSSProperties | undefined = square
      ? undefined
      : { height: "auto", aspectRatio: w && h ? `${w} / ${h}` : "4 / 3", maxHeight: 260 };
    return (
      <div className={`cl-gif img${square ? " sq" : ""}`} style={style}>
        <span className="cl-gl">GIF</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={title ?? "GIF"} loading="lazy" draggable={false} />
        {caption ? <div className="cl-cp">{caption}</div> : null}
      </div>
    );
  }
  if (!gif) return null;
  return (
    <div className={`cl-gif a-${gif.anim}${square ? " sq" : ""}`} style={{ background: gif.bg }}>
      <span className="cl-gl">GIF</span>
      <span className="cl-e">{gif.emoji}</span>
      {caption ? <div className="cl-cp">{caption}</div> : null}
    </div>
  );
}

/* ---------- Kappy the bird ---------- */

export function Bird({ mood }: { mood: BirdMood }) {
  let eyes: ReactNode;
  let mouth: ReactNode;
  let extra: ReactNode = null;
  if (mood === "cry") {
    eyes = <path d="M30 40q5-5 10 0M54 40q5-5 10 0" stroke="#101a2e" strokeWidth="3" fill="none" strokeLinecap="round" />;
    mouth = <path d="M46 56q4-3 8 0" stroke="#101a2e" strokeWidth="2.5" fill="none" />;
    extra = <path d="M33 46q-3 8 0 10q3-2 0-10M62 46q3 8 0 10q-3-2 0-10" fill="#6cc4ff" />;
  } else if (mood === "love") {
    eyes = <path d="M35 44c-9-6-3-13 0-8 3-5 9 2 0 8zM60 44c-9-6-3-13 0-8 3-5 9 2 0 8z" fill="#ff3b6b" />;
    mouth = <path d="M42 56q8 6 16 0" stroke="#101a2e" strokeWidth="2.5" fill="none" strokeLinecap="round" />;
  } else if (mood === "shook") {
    eyes = (
      <>
        <circle cx="35" cy="40" r="8" fill="#fff" />
        <circle cx="60" cy="40" r="8" fill="#fff" />
        <circle cx="35" cy="40" r="2.5" fill="#101a2e" />
        <circle cx="60" cy="40" r="2.5" fill="#101a2e" />
      </>
    );
    mouth = <ellipse cx="48" cy="60" rx="5" ry="6" fill="#101a2e" />;
    extra = <path d="M12 26l-6-3M14 34l-7 0M84 26l6-3" stroke="#101a2e" strokeWidth="2.5" strokeLinecap="round" />;
  } else {
    eyes = (
      <>
        <circle cx="35" cy="42" r="7" fill="#fff" />
        <circle cx="60" cy="42" r="7" fill="#fff" />
        <circle cx="37" cy="41" r="3" fill="#101a2e" />
        <circle cx="62" cy="41" r="3" fill="#101a2e" />
      </>
    );
    mouth = <path d="M40 56q8 10 16 0z" fill="#101a2e" />;
    extra = (
      <>
        <path d="M80 14l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#ffd23f" />
        <path d="M12 62l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="#ffd23f" />
      </>
    );
  }
  return (
    <svg className="cl-bird" viewBox="0 0 96 96" aria-hidden>
      <ellipse cx="48" cy="58" rx="30" ry="28" fill="#2f7bff" />
      <ellipse cx="48" cy="66" rx="19" ry="16" fill="#8fc0ff" />
      <path d="M24 36q0-24 24-24t24 24z" fill="#101a2e" />
      <path d="M20 36h56" stroke="#101a2e" strokeWidth="5" strokeLinecap="round" />
      <circle cx="48" cy="11" r="3.5" fill="#ffd23f" />
      {eyes}
      <path d="M44 49l4 6 4-6z" fill="#ff9a1f" />
      {mouth}
      {extra}
    </svg>
  );
}

/* ---------- stickers ---------- */

export function StickerFace({ sticker }: { sticker: StickerRef }) {
  if (sticker.k === "txt") {
    const t = WORD_STICKERS[sticker.v];
    return (
      <span className={`cl-tstk${t.dark ? " dk" : ""}`} style={{ background: t.bg }}>
        {t.label}
      </span>
    );
  }
  if (sticker.k === "emo") return <span className="cl-estk">{EMOJI_STICKERS[sticker.v]}</span>;
  return <Bird mood={BIRD_MOODS[sticker.v]} />;
}

export function ChipSticker({ chip }: { chip: string }) {
  return (
    <span className={`cl-tstk${chipDarkText(chip) ? " dk" : ""}`} style={{ background: chipColour(chip) }}>
      {chip}
    </span>
  );
}

/* ---------- voice note (colour pill) ---------- */

export function VoicePill({
  comment,
  colour,
  active,
  playing,
  pos,
  speed,
  onToggle,
  onSpeed,
  onSeek,
}: {
  comment: LifeComment;
  colour: string;
  /** this note is the one loaded (playing or paused part-way) */
  active: boolean;
  playing: boolean;
  /** seconds played so far (only meaningful while `playing`) */
  pos: number;
  speed: 1 | 1.5 | 2;
  onToggle: () => void;
  onSpeed: () => void;
  /** tap or drag on the waveform to jump to that moment (0..1) */
  onSeek: (frac: number) => void;
}) {
  const v = comment.voice!;
  const progress = active ? Math.min(1, pos / v.dur) : 0;
  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek((e.clientX - r.left) / r.width);
  };
  return (
    <div className="cl-vn" style={{ "--vc": colour } as CSSProperties}>
      <button type="button" className="cl-pl" onClick={onToggle} aria-label={playing ? "Pause voice note" : "Play voice note"}>
        {playing ? <PauseI /> : <PlayI />}
      </button>
      <div className="cl-mid">
        <div
          className="cl-wv"
          role="slider"
          aria-label="Voice note position"
          aria-valuemin={0}
          aria-valuemax={Math.round(v.dur)}
          aria-valuenow={Math.round(active ? pos : 0)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons) scrub(e);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") onSeek(((active ? pos : 0) + 5) / v.dur);
            else if (e.key === "ArrowLeft") onSeek(((active ? pos : 0) - 5) / v.dur);
          }}
        >
          {v.wave.map((h, i) => (
            <i key={i} className={i / v.wave.length < progress ? "on" : ""} style={{ height: `${Math.round(h * 100)}%` }} />
          ))}
        </div>
        <div className="cl-meta">
          <span>{fmtDur(active ? pos : v.dur)}</span>
          <button type="button" className="cl-spd" onClick={onSpeed} aria-label="Change playback speed">
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
}

export { gifById };

/* ---------- fan-menu icons ---------- */

/** The universal GIF mark: a rounded tile with the letters G I F. */
export const GifMarkI = () => (
  <svg viewBox="0 0 32 32" aria-hidden>
    <rect x="3" y="7" width="26" height="18" rx="5.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
    <path d="M12.2 13.6a3.3 3.3 0 1 0 .3 4.6v-1.9h-2.3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15.6 12.6v6.8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M19 19.4v-6.8h4.3M19 16h3.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A sticker: a rounded square with a smiley and a peeling corner. */
export const StickerMarkI = () => (
  <svg viewBox="0 0 32 32" aria-hidden>
    <path d="M9 4h14a5 5 0 0 1 5 5v9.5L18.5 28H9a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
    <path d="M28 18.5h-5a4.5 4.5 0 0 0-4.5 4.5v5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="12.2" cy="12.6" r="1.6" fill="currentColor" />
    <circle cx="19.8" cy="12.6" r="1.6" fill="currentColor" />
    <path d="M11.6 17.2c1.3 2 3.2 2.9 5 2.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
