"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { ShareModal } from "@/components/gist/ShareModal";
import {
  readImageTheme,
  replayImageUrl,
  saveImageTheme,
  type ReplayImageTheme,
} from "@/lib/replay";

/**
 * "Save image" / "Share image" for a Replay.
 *
 * Shows the REAL share image — the very same /api/og/[id] picture that
 * WhatsApp/X show for the link — and lets the person pick the Light or
 * Dark version before it's saved or sent. The choice is remembered, so
 * the next time it opens on the version they like.
 */
export function ReplayShareSheet({
  open,
  mode,
  gistId,
  year,
  caption,
  onClose,
  onDone,
}: {
  open: boolean;
  mode: "save" | "share";
  gistId: string;
  year: number;
  /** Text that rides along when sharing. */
  caption: string;
  onClose: () => void;
  /** Called after a save/share actually went through, with a short note
   * the parent can show as a toast. */
  onDone?: (note: string) => void;
}) {
  const [theme, setTheme] = useState<ReplayImageTheme>("light");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallbackOpen, setFallbackOpen] = useState(false);

  // Pick up the remembered look each time the sheet opens.
  useEffect(() => {
    if (!open) return;
    setTheme(readImageTheme());
    setBusy(false);
    setDone(false);
    setError(null);
  }, [open]);

  // The preview image reloads whenever the look changes.
  useEffect(() => {
    setReady(false);
  }, [theme, gistId, open]);

  const pick = (t: ReplayImageTheme) => {
    if (t === theme) return;
    setTheme(t);
    saveImageTheme(t);
  };

  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/gist/${encodeURIComponent(gistId)}` : "";

  async function fetchImageFile(): Promise<File> {
    const res = await fetch(replayImageUrl(gistId, theme, true), { cache: "no-store" });
    if (!res.ok) throw new Error("image");
    const blob = await res.blob();
    return new File([blob], `kampos-replay-${year}-${theme}.png`, { type: "image/png" });
  }

  async function go() {
    setBusy(true);
    setError(null);
    try {
      if (mode === "save") {
        const file = await fetchImageFile();
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        setDone(true);
        window.setTimeout(() => {
          onDone?.(`Saved the ${theme} image`);
          onClose();
        }, 1100);
        return;
      }

      // Share: the real image + link through the phone's own share sheet
      // when it can take files; otherwise just the link, or (desktop) the
      // same fallback sheet the rest of the app shares through.
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          const file = await fetchImageFile();
          if (navigator.canShare?.({ files: [file] })) {
            await navigator.share({ files: [file], text: `${caption}\n${shareUrl}` });
          } else {
            await navigator.share({ text: caption, url: shareUrl });
          }
          setDone(true);
          window.setTimeout(() => {
            onDone?.("Shared");
            onClose();
          }, 900);
        } catch (err) {
          // They closed the share sheet — not an error.
          if ((err as { name?: string })?.name !== "AbortError") throw err;
        }
        return;
      }
      setFallbackOpen(true);
    } catch {
      setError("Could not get the image. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal open={open} onClose={onClose} variant="sheet" desktopCenter>
        <div
          className="rounded-t-[28px] bg-surface-2 px-4 pb-[max(20px,env(safe-area-inset-bottom,0px))] pt-5 font-nunito text-ink shadow-2xl md:rounded-[28px]"
          data-testid="replay-share-sheet"
        >
          <div className="flex items-center gap-2.5 text-[19px] font-black">
            {done && (
              <span
                aria-hidden="true"
                className="flex h-7 w-7 scale-110 items-center justify-center rounded-full border-[2.5px] border-brand bg-brand text-[15px] font-black text-white"
              >
                ✓
              </span>
            )}
            <h2 data-testid="replay-sheet-title">
              {done
                ? mode === "save"
                  ? "Saved to your device"
                  : "Shared"
                : mode === "save"
                  ? "Save your Replay"
                  : "Share your Replay"}
            </h2>
          </div>
          <p className="mt-1.5 text-[13.5px] font-bold text-muted">Pick how you want it to look.</p>

          <div className="mb-4 mt-3.5 flex justify-center gap-3.5" role="group" aria-label="Image style">
            <ThemeCircle kind="light" selected={theme === "light"} onPick={() => pick("light")} />
            <ThemeCircle kind="dark" selected={theme === "dark"} onPick={() => pick("dark")} />
          </div>

          <div className="relative mb-3.5 aspect-[1200/630] w-full overflow-hidden rounded-xl bg-brand/10 shadow-[0_0_0_1px_var(--color-line),0_14px_24px_-14px_rgba(11,42,107,0.5)]">
            {!ready && (
              <div className="absolute inset-0 animate-pulse bg-brand/10" aria-hidden="true" />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={`${gistId}-${theme}`}
              ref={(el) => {
                if (el && el.complete && el.naturalWidth > 0) setReady(true);
              }}
              src={replayImageUrl(gistId, theme)}
              alt={`Your Replay, ${theme} version`}
              data-testid="replay-sheet-preview"
              data-theme={theme}
              onLoad={() => setReady(true)}
              onError={() => setError("Could not load the image preview.")}
              className={`h-full w-full object-cover transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`}
            />
          </div>

          {error && (
            <p role="alert" className="mb-2 text-center text-sm font-bold text-danger">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={go}
            disabled={busy || done || !ready}
            data-testid="replay-sheet-go"
            className="flex h-[54px] w-full items-center justify-center rounded-2xl bg-[linear-gradient(180deg,#1f68d0,#165abf)] text-lg font-black text-white shadow-[0_10px_20px_-12px_rgba(22,90,191,0.9)] transition active:scale-[0.97] disabled:opacity-70"
          >
            {busy ? "One sec…" : done ? "Done" : mode === "save" ? "Save image" : "Share image"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mt-1.5 h-11 w-full text-[15px] font-extrabold text-muted"
          >
            Cancel
          </button>
        </div>
      </Modal>
      <ShareModal
        open={fallbackOpen}
        onClose={() => {
          setFallbackOpen(false);
          onClose();
        }}
        url={shareUrl}
        text={caption}
        onShared={() => onDone?.("Shared")}
      />
    </>
  );
}

function ThemeCircle({
  kind,
  selected,
  onPick,
}: {
  kind: "light" | "dark";
  selected: boolean;
  onPick: () => void;
}) {
  const isLight = kind === "light";
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={selected}
      aria-label={isLight ? "Light" : "Dark"}
      data-testid={`replay-theme-${kind}`}
      className="flex flex-col items-center gap-1.5"
    >
      <span
        className={`relative flex h-[60px] w-[60px] items-center justify-center rounded-full transition-all duration-300 ${
          isLight
            ? "bg-white text-[#e0a800] shadow-[0_0_0_1.5px_#d5ddee,0_8px_14px_-8px_rgba(17,32,54,0.35)]"
            : "bg-[linear-gradient(160deg,#16275a,#0a1230)] text-[#9fd4ff] shadow-[0_0_0_1.5px_#0a1230,0_8px_14px_-8px_rgba(10,18,48,0.8)]"
        } ${
          selected
            ? "scale-105 !shadow-[0_0_0_3px_var(--color-surface-2),0_0_0_6px_var(--color-brand),0_12px_20px_-10px_rgba(22,90,191,0.7)]"
            : "scale-90 opacity-60"
        }`}
      >
        {isLight ? (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
          </svg>
        ) : (
          <svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M20.4 14.6A8.6 8.6 0 019.4 3.6a.6.6 0 00-.8-.7A9.6 9.6 0 1021.1 15.4a.6.6 0 00-.7-.8z" />
          </svg>
        )}
        <span
          aria-hidden="true"
          className={`absolute -right-[3px] -top-[3px] flex h-[22px] w-[22px] items-center justify-center rounded-full border-[2.5px] border-surface-2 bg-brand transition-transform duration-300 ${
            selected ? "scale-100" : "scale-0"
          }`}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
      </span>
      <em className={`text-[13px] font-black not-italic ${selected ? "text-ink" : "text-muted"}`}>
        {isLight ? "Light" : "Dark"}
      </em>
    </button>
  );
}
