"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useAuthStore, type AuthGateState } from "@/stores/authStore";
import { destinationFor } from "@/lib/authGate";
import { hardNavigate } from "@/lib/hardNavigate";
import { AuthShell } from "@/components/layout/AuthShell";
import { FormSkeleton } from "@/components/ui/FormSkeleton";

/** If the backend is slow to answer, stop holding the form back after this
 * long — better a form that may redirect later than a spinner that hangs. */
const MAX_HOLD_MS = 2500;

/**
 * Optimistic client-side gate for guest-facing auth pages (login, signup,
 * forgot-password, reset-password). These used to block on gateServer — a
 * full server-to-backend round trip — before rendering anything, which
 * meant every visitor sat through a loading skeleton just so the rare
 * already-logged-in visitor could be redirected away. The overwhelmingly
 * common visitor here is a fresh guest, for whom that check always came
 * back "yes, stay" anyway.
 *
 * By default this renders its children immediately and quietly resolves the
 * real auth state after mount, redirecting only if the visitor shouldn't be
 * here. Nothing sensitive is gated by this (a guest-facing form has nothing
 * to leak).
 *
 * `holdWhileChecking` is for the one visitor that default is wrong for: a
 * browser that already carries a session cookie (the server page tells us).
 * That person is probably logged in, so painting the login form for them
 * only to yank it away a moment later is exactly the glitch to avoid — show
 * a neutral skeleton until the check answers, then either redirect (the
 * skeleton just stays until the new page loads) or reveal the form (their
 * cookie turned out to be dead). A brand-new guest has no cookie, never
 * holds, and still sees the form instantly.
 */
export function RedirectIfNotAllowed({
  allow,
  holdWhileChecking = false,
  children,
}: {
  allow: AuthGateState[];
  holdWhileChecking?: boolean;
  children?: ReactNode;
}) {
  const resolveAuthState = useAuthStore((s) => s.resolveAuthState);
  const [holding, setHolding] = useState(holdWhileChecking);

  useEffect(() => {
    let redirecting = false;
    const timer = holdWhileChecking ? window.setTimeout(() => setHolding(false), MAX_HOLD_MS) : null;
    // silent: true — this is a quiet background peek, not a form submit;
    // it must not touch the shared `loading` flag a page's own submit
    // button reads (see resolveAuthState's own docstring).
    void resolveAuthState({ silent: true })
      .then((state) => {
        // "unknown" means the backend couldn't give a clear answer (slow,
        // unreachable, errored) — NOT "you don't belong here." Redirecting
        // on it would bounce a perfectly legitimate guest to /login just
        // because a background check happened to fail, which is exactly
        // the bug this comment is here to prevent from creeping back in.
        // Every other real state (guest/needs-otp/needs-profile/active) is
        // a genuine answer and still gets acted on normally.
        if (state !== "unknown" && !allow.includes(state)) {
          redirecting = true;
          // Fresh load, not router.replace — see hardNavigate.ts. This is the
          // "the app got it wrong, correct it" path, so it must never be able
          // to replay an old remembered redirect and loop.
          hardNavigate(destinationFor(state));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (timer) window.clearTimeout(timer);
        if (!redirecting) setHolding(false);
      });
    return () => {
      if (timer) window.clearTimeout(timer);
    };
    // Deliberately mount-only — this is a one-time "should I actually be
    // on this page" check, not something that should re-run on re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (holding) {
    return (
      <AuthShell>
        <FormSkeleton />
      </AuthShell>
    );
  }
  return <>{children}</>;
}
