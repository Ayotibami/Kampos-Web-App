/**
 * Which profile becomes active after a fresh login.
 *
 * The session starts with no active profile; the client activates one. The
 * rule: the profile the account used last (the backend remembers it, see
 * accounts.last_active_avitag) if the account still owns it — otherwise the
 * first in the list, which the backend sorts newest-first.
 */
export function pickActiveProfile<T extends { avitag: string }>(
  profiles: readonly T[],
  lastActiveAvitag: string | null | undefined,
): T | undefined {
  if (profiles.length === 0) return undefined;
  if (lastActiveAvitag) {
    const match = profiles.find((p) => p.avitag === lastActiveAvitag);
    if (match) return match;
  }
  return profiles[0];
}
