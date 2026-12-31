/**
 * Sign in with Google (Google Identity Services) helpers.
 *
 * The button is Google's own official one — it returns a signed ID token to
 * our callback, which we hand to the backend (POST /auth/oauth/google); the
 * backend verifies it and starts the normal cookie session. Nothing here
 * ever sees a password or a Google access token.
 *
 * NEXT_PUBLIC_GOOGLE_CLIENT_ID is the *Web* OAuth client id. When it isn't set
 * the whole feature quietly stays hidden, so the page ships safely before
 * the env var is configured.
 */
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";

interface GoogleIdApi {
  initialize: (cfg: {
    client_id: string;
    callback: (r: { credential?: string }) => void;
    ux_mode?: "popup" | "redirect";
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_prompt?: boolean;
  }) => void;
  renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleIdApi } };
  }
}

/** Google refuses to sign anyone in from inside another app's built-in
 * browser (Instagram, Facebook, TikTok, Snapchat, WeChat, LinkedIn, an
 * Android WebView...) — the page loads but the popup dies with a
 * "disallowed_useragent" error. Kampos links are shared into exactly those
 * apps, so we spot them up front and tell people to open the page in their
 * real browser instead of showing a button that can't work. */
export function isEmbeddedBrowser(ua: string): boolean {
  if (!ua) return false;
  if (/(FBAN|FBAV|FB_IAB|Instagram|Snapchat|musical_ly|TikTok|BytedanceWebview|MicroMessenger|LinkedInApp|Twitter|Pinterest|Line\/)/i.test(ua)) {
    return true;
  }
  // Android System WebView announces itself with "; wv)".
  return /Android.*; wv\)/i.test(ua);
}

let gsiPromise: Promise<void> | null = null;

/** Loads Google's script once per page life. Rejects if it's blocked (an
 * ad-blocker, a strict network) so the caller can show a calm fallback. */
export function loadGsi(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsiPromise) return gsiPromise;
  gsiPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.defer = true;
    s.onload = () => (window.google?.accounts?.id ? resolve() : reject(new Error("gsi missing")));
    s.onerror = () => {
      gsiPromise = null; // allow a retry on the next mount
      s.remove();
      reject(new Error("gsi blocked"));
    };
    document.head.appendChild(s);
  });
  return gsiPromise;
}

// google.accounts.id.initialize() should run once per page; remount-safe by
// routing every result through whichever button is currently on screen.
let initialized = false;
let currentCallback: ((credential: string) => void) | null = null;

export function setGoogleCredentialHandler(cb: ((credential: string) => void) | null): void {
  currentCallback = cb;
}

export function initGoogleOnce(): void {
  if (initialized || !GOOGLE_CLIENT_ID) return;
  const id = window.google?.accounts?.id;
  if (!id) return;
  id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: (r) => {
      if (r.credential) currentCallback?.(r.credential);
    },
    ux_mode: "popup",
    auto_select: false,
    cancel_on_tap_outside: true,
  });
  initialized = true;
}

/** Google's own icon-only button (just the "G" in a circle, ~40px). Google
 * allows this form and draws it itself, so it stays the official, trusted
 * button — we only choose its shape and a light or dark look. */
export function renderGoogleButton(el: HTMLElement, opts: { dark: boolean }): void {
  const id = window.google?.accounts?.id;
  if (!id) return;
  el.innerHTML = "";
  id.renderButton(el, {
    type: "icon",
    theme: opts.dark ? "filled_black" : "outline",
    size: "large",
    shape: "circle",
  });
}
