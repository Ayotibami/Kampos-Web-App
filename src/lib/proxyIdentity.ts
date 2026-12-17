/**
 * Proves to the backend that a request came from THIS app's server, and tells
 * it which real visitor it is acting for.
 *
 * Why: the backend rate-limits per client IP, but every call from this app's
 * server (the /api/v1 proxy, server-rendered pages, the token-refresh proxy)
 * reaches it from Vercel's address — so without help every visitor would share
 * one bucket. The backend can't just believe an `X-Forwarded-For` header,
 * because anyone can forge one. Instead we send a shared secret next to the
 * claimed IP; the backend only trusts the IP when the secret matches (see
 * KamposBackend `middleware/trustedProxy.ts`).
 *
 * PROXY_SHARED_SECRET must be the same value here and on the backend. It is
 * server-only (deliberately NOT NEXT_PUBLIC_) and must never reach a browser.
 * If it is unset nothing is sent and the backend behaves exactly as before.
 */

export const PROXY_SECRET_HEADER = "x-kampos-proxy-secret";
export const CLIENT_IP_HEADER = "x-kampos-client-ip";

/** Same floor the backend enforces — shorter secrets are treated as unset. */
const MIN_SECRET_LENGTH = 16;

function getSecret(): string {
  const s = process.env.PROXY_SHARED_SECRET?.trim() ?? "";
  return s.length >= MIN_SECRET_LENGTH ? s : "";
}

/**
 * The visitor's IP as seen by the platform in front of us. Vercel overwrites
 * all three headers itself (a client cannot spoof them through it), and we
 * prefer the most Vercel-specific one first.
 */
export function clientIpFrom(h: Headers): string | null {
  const vercel = h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercel) return vercel;
  const real = h.get("x-real-ip")?.trim();
  if (real) return real;
  const xff = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || null;
}

/** Headers to add to a backend call made on behalf of the request `source`.
 * Empty when no secret is configured or the visitor's IP isn't known. */
export function identityHeaders(source: Headers): Record<string, string> {
  const secret = getSecret();
  if (!secret) return {};
  const ip = clientIpFrom(source);
  if (!ip) return {};
  return { [PROXY_SECRET_HEADER]: secret, [CLIENT_IP_HEADER]: ip };
}

/** Removes any identity headers a visitor tried to send us themselves, so
 * only the values this app sets can ever reach the backend. */
export function stripIdentityHeaders(h: Headers): void {
  h.delete(PROXY_SECRET_HEADER);
  h.delete(CLIENT_IP_HEADER);
}
