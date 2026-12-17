import { cookies } from "next/headers";
import { env } from "./env";
import { backendFetch } from "./backendFetch";
import type { Gist, GistCounts } from "@/types";

export interface GistContext {
  target: Gist;
  before: Gist[];
  after: Gist[];
}

/**
 * Same normalization the client-side gistStore does — the backend returns
 * reactions_count/comments_count/views_count etc. as flat fields on each
 * gist row, but the frontend reads them nested under `gist.counts`.
 * Without this, every count silently reads as undefined → renders as 0.
 * Duplicated here (not imported from gistStore) so server components don't
 * pull in the entire Zustand store just for one pure function.
 */
function normalizeGist(raw: Gist): Gist {
  const counts: GistCounts = {
    reactions_count: Number(
      raw.reactions_count ?? raw.counts?.reactions_count ?? 0,
    ),
    comments_count: Number(
      raw.comments_count ?? raw.counts?.comments_count ?? 0,
    ),
    views_count: Number(raw.views_count ?? raw.counts?.views_count ?? 0),
    reports_count: Number(raw.reports_count ?? raw.counts?.reports_count ?? 0),
    shares_count: Number(raw.shares_count ?? raw.counts?.shares_count ?? 0),
    reactions_by_type:
      (raw.reactions_by_type as GistCounts["reactions_by_type"]) ??
      raw.counts?.reactions_by_type,
  };
  return { ...raw, counts };
}

function normalizeGists(raw: Gist[]): Gist[] {
  return raw.map(normalizeGist);
}

/**
 * Server-side fetch for the shared-link view — same "forward the incoming
 * cookie, hit the backend directly, never cache across requests" pattern
 * resolveServerAuthState uses, but for gist data instead of account state.
 * Works identically for a guest (no cookie forwarded, backend's fakeAuth
 * middleware just treats the request as anonymous) and a real session.
 *
 * Returns null for a gist that genuinely doesn't exist (bad/stale id) —
 * the caller renders notFound() for that. A REJECTED gist still comes back
 * normally here; it's the caller's job to render the "removed" state for
 * that specific status, not this fetch's.
 */
export async function fetchGistContext(
  gistId: string,
  before = 15,
  after = 15,
): Promise<GistContext | null> {
  try {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();
    const res = await backendFetch(
      `${env.API_BASE}/gists/${encodeURIComponent(gistId)}/context?before=${before}&after=${after}`,
      {
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: GistContext };
    if (!json.data) return null;
    // Missed when this function was first written — fetchFeedGists and
    // fetchFeedPage (below) both already normalize their results, this
    // one never did. Confirmed live: every count (not just comments) on
    // GistShareView read as 0/undefined regardless of the real value,
    // since gist.counts was never populated — just silently invisible
    // until a real comment made the gap obvious.
    return {
      target: normalizeGist(json.data.target),
      before: normalizeGists(json.data.before),
      after: normalizeGists(json.data.after),
    };
  } catch {
    return null;
  }
}

/**
 * Server-side fetch for the feed's first page — same pattern as
 * fetchGistContext (forward the incoming cookie, hit the backend directly,
 * never cache). Returns an empty array on any failure so the client
 * component can gracefully fall back to its own client-side fetch.
 *
 * The backend defaults to 20 gists per page (see gist.controller.ts's list
 * handler), matching what the client-side gistStore.list() already requests.
 *
 * `feed_mode=gist` here matters, not just cosmetic: FeedContent's tab
 * defaults to "gist", so the client's own first fetch always asks for the
 * viewer's own-campus pool. Without this
 * param the backend falls back to Amebo's completely unfiltered pool (see
 * gist.controller.ts's own feedModeRaw default) — the very first paint the
 * user ever sees was every campus's posts mislabeled under the Gist tab,
 * for exactly as long as it took the client-side fetch to overwrite it.
 * The backend resolves the viewer's own campus itself from the forwarded
 * session cookie (never from a client-supplied campus_tag), so this is
 * safe for guests and non-student viewers too — both gracefully degrade to
 * the same unfiltered pool server-side, same as the client-side path.
 */
export async function fetchFeedGists(): Promise<Gist[]> {
  try {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();
    const res = await backendFetch(`${env.API_BASE}/gists?limit=30&feed_mode=gist`, {
      headers: cookieHeader ? { Cookie: cookieHeader } : {},
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: Gist[] };
    return normalizeGists(json.data ?? []);
  } catch {
    return [];
  }
}

/**
 * Server-side fetch for a profile page's first page of gists — same pattern
 * as fetchFeedGists but scoped to a specific user's avitag. Returns an empty
 * array (and no total) on any failure so the client component can fall back
 * gracefully. `total` is the backend's real count behind this avitag's
 * pagination (see gist.repo.ts's countByUser) — only present because this is
 * always the first, cursor-less page.
 */
export async function fetchUserGists(
  avitag: string,
): Promise<{ gists: Gist[]; total?: number }> {
  try {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();
    const res = await backendFetch(
      `${env.API_BASE}/gists/user/${encodeURIComponent(avitag)}?limit=30`,
      {
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) return { gists: [] };
    const json = (await res.json()) as { data?: Gist[]; total?: number };
    return { gists: normalizeGists(json.data ?? []), total: json.total };
  } catch {
    return { gists: [] };
  }
}
