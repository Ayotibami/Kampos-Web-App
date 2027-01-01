"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type MouseEvent } from "react";
import { CHIPS, fmtDur, gifById, isBigEmoji } from "./model";
import { MAX_VOICE_SECONDS, MicError, micMessage, startRecorder, type Recorder } from "./voice";
import { BinI, GifMarkI, GifTile, MicI, PlusI, SendI, StickerMarkI, XI } from "./parts";
import { Picker, type AttachGif } from "./Picker";
import type { LifeApi } from "./types";

export interface LifeComposerHandle {
  focus(): void;
}

const BARS = 30;

/** Where each fan button lands (px right / up from the + button). */
const FAN: Array<{ key: "gif" | "stk"; label: string; bg: string; x: number; y: number }> = [
  { key: "gif", label: "GIF", bg: "#0f9d8a", x: 0, y: 0 },
  { key: "stk", label: "Sticker", bg: "#f5b800", x: 4, y: -64 },
];

/** Keep the text box focused (and the phone keyboard open) when tapping these. */
const keepFocus = (e: MouseEvent) => e.preventDefault();

export const LifeComposer = forwardRef<
  LifeComposerHandle,
  {
    api: LifeApi;
    onFocusChange?: (focused: boolean) => void;
    /** Lets the sheet play its confetti / scroll-to effects for a new comment. */
    onPosted?: (id: string, kind: string) => void;
    autoFocus?: boolean;
  }
>(function LifeComposer({ api, onFocusChange, onPosted: onPostedProp, autoFocus }, ref) {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);
  const onPosted = useCallback(
    (id: string | null, kind: string) => {
      if (id) onPostedProp?.(id, kind);
    },
    [onPostedProp],
  );
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  const [text, setText] = useState("");
  const [attach, setAttach] = useState<AttachGif | null>(null);
  const [fan, setFan] = useState(false);
  const [picker, setPicker] = useState<0 | 1 | null>(null);
  const [rec, setRec] = useState<{ t0: number } | null>(null);
  const [starting, setStarting] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0.08));
  const [micError, setMicError] = useState<string | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const endingRef = useRef(false);
  const finishRef = useRef<(send: boolean) => void>(() => {});

  const replyTarget = api.replyTo;
  const hasContent = text.trim().length > 0 || !!attach;

  /* tapping "Respond o" anywhere in the list pulls focus to the box */
  useEffect(() => {
    if (api.replyTo) inputRef.current?.focus();
  }, [api.replyTo]);

  const blurInput = () => inputRef.current?.blur();

  /* ---------- send ---------- */
  const send = useCallback(async () => {
    if (attach) {
      const snap = { attach, caption: text.trim() || undefined };
      setAttach(null);
      setText("");
      const id = await api.post({
        kind: "gif",
        gifId: snap.attach.id,
        gifGiphyId: snap.attach.giphyId,
        gifUrl: snap.attach.url,
        gifW: snap.attach.w,
        gifH: snap.attach.h,
        gifTitle: snap.attach.title,
        text: snap.caption,
      });
      onPosted(id, "gif");
      return;
    }
    const big = isBigEmoji(text);
    const raw = text;
    setText("");
    const id = await api.postText(raw);
    if (id) onPosted(id, big ? "big" : "text");
    else setText(raw);
  }, [api, attach, text, onPosted]);

  /* ---------- voice recording (tap bar) — real microphone ---------- */
  const finishRec = useCallback(
    async (send: boolean) => {
      const r = recorderRef.current;
      if (!r || endingRef.current) return;
      endingRef.current = true;
      recorderRef.current = null;
      setRec(null);
      if (!send) {
        r.cancel();
        api.showToast("Recording deleted");
        endingRef.current = false;
        return;
      }
      const res = await r.finish();
      endingRef.current = false;
      if (!res) {
        api.showToast("Too short. Tap the mic, then say something");
        return;
      }
      const id = await api.post({ kind: "voice", voice: { dur: res.dur, wave: res.wave, url: res.url, blob: res.blob } });
      if (id) api.showToast(`Voice note sent · ${fmtDur(res.dur)}`);
      onPosted(id, "voice");
    },
    [api, onPosted],
  );
  useEffect(() => {
    finishRef.current = (send) => void finishRec(send);
  }, [finishRec]);

  // elapsed clock + the 30s cap (the bars themselves move from the real mic level)
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => {
      const el = (Date.now() - rec.t0) / 1000;
      setElapsed(el);
      if (el >= MAX_VOICE_SECONDS) finishRef.current(true);
    }, 100);
    return () => clearInterval(t);
  }, [rec]);

  // never leave the mic on if the sheet closes mid-recording
  useEffect(
    () => () => {
      recorderRef.current?.cancel();
      recorderRef.current = null;
    },
    [],
  );

  const onMic = async () => {
    if (starting || rec) return;
    blurInput();
    setFan(false);
    setMicError(null);
    setStarting(true);
    try {
      const r = await startRecorder((lvl) => setLevels((prev) => [...prev.slice(1), Math.max(0.08, lvl)]));
      recorderRef.current = r;
      setElapsed(0);
      setLevels(Array(BARS).fill(0.08));
      setRec({ t0: Date.now() });
    } catch (e) {
      const msg = micMessage(e instanceof MicError ? e.reason : "failed");
      setMicError(msg);
      api.showToast("Can't record right now");
      setTimeout(() => setMicError(null), 6000);
    } finally {
      setStarting(false);
    }
  };

  /* ---------- fan / picker ---------- */
  const onFan = (key: (typeof FAN)[number]["key"]) => {
    setFan(false);
    if (key === "gif") setPicker(0);
    else setPicker(1);
  };

  const placeholder = replyTarget ? `Respond to ${replyTarget.author.handle}...` : "Talk your own...";
  const attachedDemo = attach?.id ? gifById(attach.id) : null;

  return (
    <>
      <div className="cl-chiprow" aria-label="Quick responses">
        {CHIPS.map((chip, i) => (
          <button
            key={chip}
            type="button"
            className={`cl-qc c${i}`}
            onMouseDown={keepFocus}
            onClick={async () => {
              const id = await api.post({ kind: "chip", chip });
              onPosted(id, "chip");
            }}
          >
            {chip}
          </button>
        ))}
      </div>

      {replyTarget ? (
        <div className="cl-rbar">
          <span>
            Responding to <b>{replyTarget.author.handle}</b>
          </span>
          <button type="button" onMouseDown={keepFocus} onClick={() => api.cancelReply()} aria-label="Cancel reply">
            <XI />
          </button>
        </div>
      ) : null}

      {attach ? (
        <div className="cl-prev">
          <div className="pt">{attachedDemo ? <GifTile gif={attachedDemo} square /> : <GifTile url={attach.url} title={attach.title} square />}</div>
          <div className="pn">
            {attach.title || "GIF"}
            <small>GIF · tap send, or add a caption</small>
          </div>
          <button type="button" onClick={() => setAttach(null)} aria-label="Remove GIF">
            <XI />
          </button>
        </div>
      ) : null}

      {micError ? (
        <div className="cl-rerr" role="alert">
          {micError}
        </div>
      ) : null}

      <div className="cl-comp">
        <button
          type="button"
          className={`cl-ib plus${fan ? " open" : ""}`}
          onMouseDown={keepFocus}
          onClick={() => {
            blurInput();
            setFan((f) => !f);
          }}
          aria-label="Add something"
          aria-expanded={fan}
        >
          <PlusI />
        </button>
        <div className="cl-inwrap">
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => onFocusChange?.(true)}
            onBlur={() => onFocusChange?.(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hasContent) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={placeholder}
            maxLength={500}
            autoComplete="off"
            enterKeyHint="send"
            style={isBigEmoji(text) ? { fontSize: 22 } : undefined}
            aria-label="Write a comment"
          />
        </div>
        <button
          type="button"
          className={`cl-go${hasContent ? "" : " vmic"}`}
          onMouseDown={hasContent ? keepFocus : undefined}
          onClick={hasContent ? () => void send() : () => void onMic()}
          disabled={starting}
          aria-label={hasContent ? "Send comment" : "Record voice note"}
        >
          {hasContent ? <SendI /> : <MicI />}
        </button>
      </div>

      {fan ? (
        <>
          <div className="cl-fanbg" onClick={() => setFan(false)} aria-hidden />
        </>
      ) : null}
      <div className={`cl-fan${fan ? " open" : ""}`} aria-hidden={!fan}>
        {FAN.map((f, i) => (
          <button
            key={f.key}
            type="button"
            tabIndex={fan ? 0 : -1}
            aria-label={f.label}
            title={f.label}
            onClick={() => onFan(f.key)}
            style={{ background: f.bg, ["--x" as string]: `${f.x}px`, ["--y" as string]: `${f.y}px`, transitionDelay: fan ? `${i * 0.05}s` : "0s" }}
          >
            {f.key === "gif" ? <GifMarkI /> : <StickerMarkI />}
          </button>
        ))}
      </div>

      {picker !== null ? (
        <Picker
          initialTab={picker}
          onClose={() => setPicker(null)}
          onPickGif={(g) => {
            setAttach(g);
            setPicker(null);
            inputRef.current?.focus();
          }}
          onPickSticker={async (s) => {
            setPicker(null);
            const id = await api.post({ kind: "sticker", sticker: s });
            onPosted(id, "sticker");
          }}
          onPickGiphySticker={async (g) => {
            setPicker(null);
            const id = await api.post({
              kind: "sticker",
              stickerUrl: g.url,
              stickerW: g.w,
              stickerH: g.h,
              stickerTitle: g.title,
              stickerGifId: g.giphyId,
            });
            onPosted(id, "sticker");
          }}
        />
      ) : null}

      {rec ? (
        <div className="cl-recbar" role="group" aria-label="Recording voice note">
          <span className="cl-rdot" />
          <span className="cl-rtime">{fmtDur(elapsed)}</span>
          <div className="cl-live" aria-hidden>
            {levels.map((l, i) => (
              <i key={i} style={{ height: `${Math.round(l * 100)}%` }} />
            ))}
          </div>
          <button type="button" className="cl-rbtn del" onClick={() => void finishRec(false)} aria-label="Delete recording">
            <BinI />
          </button>
          <button type="button" className="cl-rbtn snd" onClick={() => void finishRec(true)} aria-label="Send voice note">
            <SendI />
          </button>
        </div>
      ) : null}
    </>
  );
});
