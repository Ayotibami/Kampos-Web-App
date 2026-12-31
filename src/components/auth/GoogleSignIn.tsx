"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorModal, ConfirmModal } from "@/components/ui/FeedbackModal";
import { useAuthStore } from "@/stores/authStore";
import { destinationFor } from "@/lib/authGate";
import { apiErrorMessage } from "@/lib/api";
import axios from "axios";
import {
  GOOGLE_CLIENT_ID,
  initGoogleOnce,
  isEmbeddedBrowser,
  loadGsi,
  renderGoogleButton,
  setGoogleCredentialHandler,
} from "@/lib/googleAuth";
import { notifyAuthToast } from "@/components/auth/AuthToast";
import { env } from "@/lib/env";

type Mode = "login" | "signup";
type Phase = "loading" | "ready" | "embedded" | "unavailable";

function errorCode(err: unknown): string | undefined {
  if (!axios.isAxiosError(err)) return undefined;
  return (err.response?.data as { code?: string } | undefined)?.code;
}

/**
 * "or  Continue with Google" for the login and signup screens. Renders
 * nothing at all until a client id is configured. One tap signs in an
 * existing account, or creates a new one that then goes on to profile setup
 * (Google already verified the email, so there's no OTP step).
 */
export function GoogleSignIn({ mode, disabled }: { mode: Mode; disabled?: boolean }) {
  const router = useRouter();
  const googleLogin = useAuthStore((s) => s.googleLogin);
  const holderRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The Google token is parked here while a deactivated account is asked
  // "reactivate?" — it stays valid for the better part of an hour.
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [reactivating, setReactivating] = useState(false);

  const finish = useCallback(
    async (token: string, reactivate: boolean) => {
      const { state, isNew } = await googleLogin(token, { reactivate });
      if (isNew) notifyAuthToast("signup");
      router.replace(destinationFor(state));
    },
    [googleLogin, router],
  );

  const onCredential = useCallback(
    async (token: string) => {
      setBusy(true);
      try {
        await finish(token, false);
      } catch (err) {
        setBusy(false);
        if (errorCode(err) === "ACCOUNT_DEACTIVATED") {
          setPendingToken(token);
          return;
        }
        setError(apiErrorMessage(err, "Google sign-in failed"));
      }
    },
    [finish],
  );

  const confirmReactivate = async () => {
    if (!pendingToken) return;
    setReactivating(true);
    try {
      await finish(pendingToken, true);
      setPendingToken(null);
    } catch (err) {
      setReactivating(false);
      setPendingToken(null);
      setError(apiErrorMessage(err, "Failed to reactivate account"));
    }
  };

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    if (isEmbeddedBrowser(navigator.userAgent)) {
      setPhase("embedded");
      return;
    }
    let alive = true;
    setGoogleCredentialHandler((t) => void onCredential(t));
    loadGsi()
      .then(() => {
        if (!alive) return;
        initGoogleOnce();
        setPhase("ready");
      })
      .catch(() => alive && setPhase("unavailable"));
    return () => {
      alive = false;
      setGoogleCredentialHandler(null);
    };
  }, [onCredential]);

  // Draw Google's icon button, and draw it again if the theme flips between
  // light and dark.
  useEffect(() => {
    if (phase !== "ready") return;
    const draw = () => {
      const holder = holderRef.current;
      if (!holder) return;
      renderGoogleButton(holder, { dark: document.documentElement.classList.contains("dark") });
    };
    draw();
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, [phase]);

  if (!GOOGLE_CLIENT_ID) return null;

  return (
    <div data-testid="google-signin" className="space-y-4">
      <ErrorModal open={!!error} onClose={() => setError(undefined)} message={error} />
      <ConfirmModal
        open={!!pendingToken}
        onClose={() => (reactivating ? undefined : setPendingToken(null))}
        onConfirm={confirmReactivate}
        title="Welcome back!"
        message="You deactivated this account — nothing was lost while you were away. Reactivate it now and you're good to go."
        confirmLabel="Reactivate"
        loading={reactivating}
      />

      {phase === "embedded" ? (
        <p
          data-testid="google-embedded-note"
          className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-center font-nunito text-[13px] font-semibold leading-snug text-muted"
        >
          To use Google sign-in, open this page in Chrome or Safari (tap the ⋯ menu, then &ldquo;Open in browser&rdquo;).
        </p>
      ) : phase === "unavailable" ? (
        <p className="text-center font-nunito text-[13px] font-semibold text-muted">
          Google sign-in couldn&apos;t load. Check your connection or use your email below.
        </p>
      ) : (
        <div className="flex min-h-[40px] justify-center">
          <div className="relative flex h-10 w-10 items-center justify-center">
            <div
              ref={holderRef}
              className={`flex justify-center transition-opacity ${busy || disabled ? "pointer-events-none opacity-50" : ""}`}
            />
            {phase === "loading" && (
              <div className="absolute inset-0 animate-pulse rounded-full border border-line bg-surface-2" aria-hidden="true" />
            )}
          </div>
        </div>
      )}

      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        <span className="font-nunito text-[11px] font-bold uppercase tracking-wider text-muted">
          {mode === "signup" ? "or sign up with email" : "or use your email"}
        </span>
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}

/**
 * One small line at the very bottom of the login/signup card. A one-tap
 * Google signup skips the signup tick box, so this is what records that
 * continuing means agreeing to the Terms and Privacy Policy. Only shown when
 * Google sign-in is switched on.
 */
export function GoogleTerms({ mode }: { mode: Mode }) {
  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <p data-testid="google-terms" className="text-center font-nunito text-[11px] leading-relaxed text-muted">
      {mode === "signup" ? "Signing up with Google also means you agree to Kampos " : "By continuing, you agree to Kampos "}
      <a href={env.TERMS_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline underline-offset-2">
        Terms
      </a>{" "}
      &amp;{" "}
      <a href={env.PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline underline-offset-2">
        Privacy Policy
      </a>
    </p>
  );
}
