"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Plus, RefreshCw, X } from "lucide-react";
import { ALLOWED_IMAGE_TYPES, isGenuineMedia } from "@/lib/mediaValidation";
import { celebratePhoto } from "./replayFx";
import { ReplayTopBar } from "./ReplayTopBar";

/** Generous cap on what we accept — the photo is shrunk on the device
 * before upload, so a big phone photo is fine. */
const MAX_PICK_BYTES = 25 * 1024 * 1024;
const PICKABLE = ALLOWED_IMAGE_TYPES.filter((t) => t !== "image/gif");

export interface ReplayPhoto {
  file: File;
  url: string;
}

/**
 * Step 2 — "Oya, show us the moment". One optional photo of the year:
 * choose from the gallery, take one, or drag one in. Shown as a tilted
 * polaroid with change/remove, and the bottom button reads "Skip and post"
 * until there's a photo, then "Post my <year>".
 */
export function PhotoStep({
  year,
  photo,
  onPhoto,
  onBack,
  onPost,
  posting,
  error,
}: {
  year: number;
  photo: ReplayPhoto | null;
  onPhoto: (photo: ReplayPhoto | null) => void;
  onBack: () => void;
  onPost: () => void;
  posting: boolean;
  /** A post error from the parent (offline, server said no). */
  error: string | null;
}) {
  const [pickError, setPickError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const polaroidRef = useRef<HTMLElement>(null);
  const celebrateNext = useRef(false);

  // Fire the confetti once the polaroid is actually on screen.
  useEffect(() => {
    if (photo && celebrateNext.current) {
      celebrateNext.current = false;
      const t = window.setTimeout(() => celebratePhoto(polaroidRef.current), 500);
      return () => window.clearTimeout(t);
    }
  }, [photo]);

  async function take(file: File | undefined) {
    if (!file) return;
    if (!(PICKABLE as readonly string[]).includes(file.type)) {
      setPickError("That is not a photo. Pick a JPG, PNG or WebP.");
      return;
    }
    if (file.size > MAX_PICK_BYTES) {
      setPickError("That photo is too big. Pick one under 25 MB.");
      return;
    }
    if (!(await isGenuineMedia(file))) {
      setPickError("We could not read that file as a photo. Try another one.");
      return;
    }
    setPickError(null);
    if (photo) URL.revokeObjectURL(photo.url);
    celebrateNext.current = true;
    onPhoto({ file, url: URL.createObjectURL(file) });
  }

  function remove() {
    if (photo) URL.revokeObjectURL(photo.url);
    setPickError(null);
    onPhoto(null);
  }

  const shownError = error ?? pickError;

  return (
    <div className="relative min-h-dvh pb-[110px]">
      <ReplayTopBar
        onBack={onBack}
        backLabel="Back to the checklist"
        right={<span className="w-11 text-center font-nunito text-[13px] font-black text-muted">2 / 2</span>}
      />

      <div className="mx-auto w-full max-w-[520px] px-[18px] font-nunito">
        <h1 className="mt-6 text-[37px] font-black leading-[1.05] tracking-[-0.8px] text-ink">
          Oya, show us{" "}
          <b className="bg-[linear-gradient(transparent_58%,#ffd45e_58%)] px-[3px] font-black">the moment</b> 📸
        </h1>
        <p className="mt-4 text-[15.5px] font-bold leading-[1.55] text-muted">
          Drop the one picture that says {year} for you. It could be you, the W&apos;s, that random encounter, or anything
          wey really stand out and you caught am on camera. We&apos;ll put it inside your Kampos Replay.
        </p>

        {!photo ? (
          <div
            data-testid="replay-drop"
            onDragEnter={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void take(e.dataTransfer.files?.[0]);
            }}
            className={`mt-6 flex flex-col items-center gap-1.5 rounded-[28px] border-[2.5px] border-dashed px-[18px] pb-5 pt-[30px] text-center transition ${
              over
                ? "scale-[1.015] border-brand bg-brand/10"
                : "border-[#9db8ea] bg-[linear-gradient(180deg,rgba(22,90,191,0.06),transparent)] dark:border-white/25"
            }`}
          >
            <div className="relative flex h-[84px] w-[84px] items-center justify-center rounded-full bg-[#ffd45e] text-[#0b2a6b] shadow-[0_14px_24px_-12px_rgba(255,170,0,0.8)] motion-safe:animate-[rp-float_3.4s_ease-in-out_infinite]">
              <Camera className="h-9 w-9" strokeWidth={2.2} aria-hidden="true" />
              <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-[3px] border-surface bg-brand text-white">
                <Plus className="h-3.5 w-3.5" strokeWidth={4} aria-hidden="true" />
              </span>
            </div>
            <h2 className="mt-3.5 text-[21px] font-black text-ink">Add your photo</h2>
            <p className="max-w-[260px] text-sm font-bold leading-snug text-muted">
              JPG, PNG or WebP. Pick it from your gallery or snap a new one.
            </p>
            <div className="mt-4 flex w-full gap-2.5">
              <button
                type="button"
                data-testid="replay-pick"
                onClick={() => fileRef.current?.click()}
                className="h-[50px] flex-1 rounded-2xl bg-[linear-gradient(180deg,#1f68d0,#165abf)] text-[15.5px] font-black text-white shadow-[0_10px_20px_-12px_rgba(22,90,191,0.9)] transition active:scale-[0.97]"
              >
                Choose photo
              </button>
              <button
                type="button"
                data-testid="replay-cam"
                onClick={() => camRef.current?.click()}
                className="h-[50px] flex-1 rounded-2xl bg-brand/10 text-[15.5px] font-black text-brand transition active:scale-[0.97] dark:text-brand-light"
              >
                Take photo
              </button>
            </div>
          </div>
        ) : (
          <figure
            ref={polaroidRef}
            data-testid="replay-polaroid"
            className="mx-auto mt-6 max-w-[420px] rotate-[-1.6deg] rounded-[22px] bg-white p-3 pb-0 shadow-[0_30px_50px_-24px_rgba(11,42,107,0.55),0_0_0_1px_#e3e8f2] motion-safe:animate-[rp-develop_1.05s_cubic-bezier(.2,1,.3,1)_both]"
          >
            <div className="relative aspect-square overflow-hidden rounded-[14px] bg-brand/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt="Your photo of the year" className="h-full w-full object-cover" />
              <span className="absolute left-3 top-3 rounded-full bg-[#ffd45e] px-[11px] py-1.5 text-[12.5px] font-black text-[#0b2a6b] shadow-[0_8px_16px_-8px_rgba(0,0,0,0.5)]">
                📸 Photo of the year
              </span>
              <div className="absolute right-2.5 top-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Change photo"
                  data-testid="replay-change"
                  className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-white/95 text-brand-ink shadow-[0_8px_16px_-8px_rgba(0,0,0,0.5)] transition active:scale-90"
                >
                  <RefreshCw className="h-5 w-5" strokeWidth={2.4} />
                </button>
                <button
                  type="button"
                  onClick={remove}
                  aria-label="Remove photo"
                  data-testid="replay-remove"
                  className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-white/95 text-brand-ink shadow-[0_8px_16px_-8px_rgba(0,0,0,0.5)] transition active:scale-90"
                >
                  <X className="h-5 w-5" strokeWidth={2.4} />
                </button>
              </div>
            </div>
            <figcaption className="flex h-[58px] items-center justify-between text-base font-black text-brand-ink">
              Kampos Replay {year} <span className="text-[13px] font-extrabold text-[#6e6d72]">my moment</span>
            </figcaption>
          </figure>
        )}

        {shownError && (
          <p role="alert" data-testid="replay-photo-error" className="mx-0.5 mt-3 text-sm font-extrabold text-danger">
            {shownError}
          </p>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          data-testid="replay-file"
          onChange={(e) => {
            void take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          ref={camRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          data-testid="replay-cam-file"
          onChange={(e) => {
            void take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[max(16px,env(safe-area-inset-bottom,0px))] pt-3 shadow-[0_-14px_30px_-18px_rgba(17,32,54,0.3)] backdrop-blur-md">
        <div className="mx-auto w-full max-w-[520px] px-[18px]">
          <button
            type="button"
            onClick={onPost}
            disabled={posting}
            data-testid="replay-post"
            className={`flex h-14 w-full items-center justify-center gap-2 rounded-2xl font-nunito text-[17px] font-black transition active:scale-[0.97] disabled:opacity-70 ${
              photo
                ? "rp-glow bg-[linear-gradient(180deg,#1f68d0,#165abf)] text-white"
                : "border-2 border-[#b9c9e8] bg-surface-2 text-brand dark:border-white/25"
            }`}
          >
            {posting ? (
              <>
                <span className="h-5 w-5 animate-spin rounded-full border-[3px] border-current border-t-transparent" aria-hidden="true" />
                Posting…
              </>
            ) : photo ? (
              `Post my ${year}`
            ) : (
              "Skip and post"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
