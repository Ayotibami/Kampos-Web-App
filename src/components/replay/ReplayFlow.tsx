"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useReplayStore } from "@/stores/replayStore";
import { MAX_ITEM_ID, REPLAY_MIN_TICKS } from "@/lib/replay";
import { ReplayPostError, createReplay, uploadReplayPhoto } from "@/lib/replayApi";
import { ChecklistStep } from "./ChecklistStep";
import { PhotoStep, type ReplayPhoto } from "./PhotoStep";
import { PostedStep } from "./PostedStep";
import { ReplayClosed } from "./ReplayClosed";
import { disposeFx, initFx } from "./replayFx";
import type { Gist } from "@/types";

type Step = "checklist" | "photo" | "posted";

const DRAFT_KEY = "kampos-replay-draft";

function readDraft(): Set<number> {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return new Set();
    const ids = JSON.parse(raw) as unknown;
    if (!Array.isArray(ids)) return new Set();
    return new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_ITEM_ID));
  } catch {
    return new Set();
  }
}

function writeDraft(ids: Set<number>): void {
  try {
    if (ids.size === 0) window.sessionStorage.removeItem(DRAFT_KEY);
    else window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

/**
 * The whole /yearchecklist experience, as one small state machine:
 *
 *   ask the server "have you already made yours?"
 *     yes  → PostedStep in its "already done" form (never the empty form)
 *     no   → ChecklistStep → PhotoStep → (post) → PostedStep
 *
 * Ticks are kept in sessionStorage as a draft, so an accidental refresh or
 * a trip to the signup page and back doesn't lose them.
 */
export function ReplayFlow() {
  const router = useRouter();
  const status = useReplayStore((s) => s.status);
  const mine = useReplayStore((s) => s.mine);
  const win = useReplayStore((s) => s.win);
  // The Replay year that is open right now, or null while it is closed.
  const openYear = win && win.phase === "open" ? win.year : null;
  const load = useReplayStore((s) => s.load);
  const setDone = useReplayStore((s) => s.setDone);

  const [step, setStep] = useState<Step>("checklist");
  const [ticked, setTicked] = useState<Set<number>>(() => new Set());
  const [photo, setPhoto] = useState<ReplayPhoto | null>(null);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [posted, setPosted] = useState<{ gist: Gist; already: boolean; photoFailed: boolean } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const postingRef = useRef(false);
  const photoRef = useRef<ReplayPhoto | null>(null);
  photoRef.current = photo;

  // Ask the server once, load the draft, and warm up the effects.
  useEffect(() => {
    setTicked(readDraft());
    void initFx();
    void load();
    return () => {
      disposeFx();
      if (photoRef.current) URL.revokeObjectURL(photoRef.current.url);
    };
  }, [load]);

  // Already made one? Skip the form entirely.
  useEffect(() => {
    // Only while Replay is open; when it is closed they see the countdown
    // first, with a button to their Replay.
    if (status === "done" && mine && !posted && openYear !== null) {
      setPosted({ gist: mine, already: true, photoFailed: false });
      setStep("posted");
    }
  }, [status, mine, posted, openYear]);

  const toggle = useCallback((id: number) => {
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeDraft(next);
      return next;
    });
  }, []);

  const post = useCallback(async () => {
    if (postingRef.current || openYear === null) return; // a double-tap can't post twice
    postingRef.current = true;
    setPosting(true);
    setPostError(null);
    try {
      const gist = await createReplay(openYear ?? 0, [...ticked]);
      let photoFailed = false;
      let finalGist = gist;
      const pick = photoRef.current;
      if (pick) {
        try {
          const fresh = await uploadReplayPhoto(gist.gist_id, pick.file);
          if (fresh) finalGist = { ...gist, ...fresh };
        } catch {
          photoFailed = true;
        }
      }
      writeDraft(new Set());
      setDone(finalGist);
      setPosted({ gist: finalGist, already: false, photoFailed });
      setStep("posted");
    } catch (err) {
      if (err instanceof ReplayPostError && err.kind === "exists") {
        // Made one elsewhere (another tab or device) — show that one.
        await load({ force: true });
        setPostError(null);
      } else if (err instanceof ReplayPostError && err.kind === "closed") {
        // The window closed while they were ticking — show the closed screen.
        await load({ force: true });
        setPostError(null);
      } else {
        setPostError(err instanceof ReplayPostError ? err.message : "Could not post your Replay. Try again.");
      }
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  }, [ticked, openYear, load, setDone]);

  const retryPhoto = useCallback(async () => {
    const pick = photoRef.current;
    if (!posted || !pick) return;
    setRetrying(true);
    try {
      const fresh = await uploadReplayPhoto(posted.gist.gist_id, pick.file);
      setPosted((p) => (p ? { ...p, gist: fresh ? { ...p.gist, ...fresh } : p.gist, photoFailed: false } : p));
    } catch {
      /* the banner stays so they can try again */
    } finally {
      setRetrying(false);
    }
  }, [posted]);

  // ---- render ----------------------------------------------------------
  if (status === "unknown" || status === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center" data-testid="replay-loading" aria-busy="true">
        <span className="h-9 w-9 animate-spin rounded-full border-4 border-brand/20 border-t-brand" aria-label="Loading" />
      </div>
    );
  }

  if (status === "error" && step !== "posted") {
    return (
      <div
        className="flex min-h-dvh flex-col items-center justify-center gap-4 px-8 text-center font-nunito"
        data-testid="replay-error"
      >
        <p className="text-lg font-black text-ink">We could not load your Replay.</p>
        <p className="text-sm font-bold text-muted">Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => void load({ force: true })}
          className="h-12 rounded-2xl bg-brand px-7 text-base font-black text-white active:scale-[0.97]"
        >
          Try again
        </button>
      </div>
    );
  }

  // Replay is closed (Feb 1 to Nov 30) and they never made one: say when it
  // opens again. If they DID make one, the effect above already moved them
  // to their posted screen, so this only shows to people with nothing to see.
  if (win && win.phase === "closed" && !(step === "posted" && posted)) {
    return (
      <ReplayClosed
        win={win}
        onClose={() => router.push("/feed")}
        onSeeLast={
          mine
            ? () => {
                setPosted({ gist: mine, already: true, photoFailed: false });
                setStep("posted");
              }
            : undefined
        }
      />
    );
  }

  if (step === "posted" && posted) {
    return (
      <PostedStep
        gist={posted.gist}
        already={posted.already}
        localPhotoUrl={photo?.url ?? null}
        photoFailed={posted.photoFailed}
        retryingPhoto={retrying}
        onRetryPhoto={retryPhoto}
        onClose={() => router.push("/feed")}
      />
    );
  }

  if (step === "photo") {
    return (
      <PhotoStep
        year={openYear ?? 0}
        photo={photo}
        onPhoto={setPhoto}
        onBack={() => setStep("checklist")}
        onPost={post}
        posting={posting}
        error={postError}
      />
    );
  }

  return (
    <ChecklistStep
      year={openYear ?? 0}
      ticked={ticked}
      onToggle={toggle}
      onContinue={() => ticked.size >= REPLAY_MIN_TICKS && setStep("photo")}
      onBack={() => router.push("/feed")}
    />
  );
}
