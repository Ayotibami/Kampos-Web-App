"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { destinationFor } from "@/lib/authGate";
import { markReplayIntent } from "@/lib/replay";
import type { AuthGateState } from "@/stores/authStore";

/**
 * For anyone who opens /yearchecklist without being fully signed in:
 * remember they came for the Replay, then send them where their account
 * state belongs (login, verify email, finish profile). Once they're in,
 * the feed's ReplayIntentRedirect brings them straight back here.
 */
export function ReplayGuestGate({ state }: { state: AuthGateState }) {
  const router = useRouter();
  useEffect(() => {
    markReplayIntent();
    router.replace(destinationFor(state));
  }, [router, state]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface" data-testid="replay-gate" aria-busy="true">
      <span className="h-9 w-9 animate-spin rounded-full border-4 border-brand/20 border-t-brand" aria-label="Taking you to sign in" />
    </div>
  );
}
