import { headers as requestHeaders } from "next/headers";
import { identityHeaders, stripIdentityHeaders } from "./proxyIdentity";

/**
 * `fetch` for server-to-backend calls made while rendering a request
 * (server components, route handlers). Identical to `fetch`, plus the
 * identity headers from proxyIdentity.ts so the backend rate-limits the real
 * visitor instead of lumping every server-rendered page into one bucket.
 *
 * Never throws because of the identity step: outside a request scope (or if
 * anything about reading headers fails) it just sends the call as-is.
 */
export async function backendFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const merged = new Headers(init.headers);
  stripIdentityHeaders(merged);
  try {
    const incoming = await requestHeaders();
    for (const [k, v] of Object.entries(identityHeaders(incoming))) merged.set(k, v);
  } catch {
    /* no request scope — send without identity */
  }
  return fetch(input, { ...init, headers: merged });
}
