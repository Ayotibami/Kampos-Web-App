import type { Metadata } from "next";
import { resolveServerAuthState } from "@/lib/serverAuth";
import { HydrateAuth } from "@/components/auth/HydrateAuth";
import { ReplayFlow } from "@/components/replay/ReplayFlow";
import { ReplayGuestGate } from "@/components/replay/ReplayGuestGate";

export const metadata: Metadata = {
  title: "Kampos Replay 2026",
  description: "Tick what you did this year, share your Kampos Replay, and see who beats your score.",
};

/**
 * Who sees what here:
 *   - signed in and set up ("active") → the Replay itself. ReplayFlow asks
 *     the server whether they've already made theirs: if so they land on
 *     the "already done" screen, never the empty form.
 *   - backend unreachable ("unknown") → render anyway; HydrateAuth
 *     re-verifies in the browser (same rule every other page follows, so
 *     a cold backend never logs anyone out).
 *   - anyone else (guest, still verifying their email, still setting up a
 *     profile) → NOT a plain redirect like other gated pages: ReplayGuestGate
 *     remembers they were heading here, then sends them to where they
 *     belong (login / verify / setup). The feed carries them back here once
 *     they're in. A plain redirect would drop that intent on the floor.
 */
export default async function YearChecklistPage() {
  const { state, account, profiles } = await resolveServerAuthState();

  if (state !== "active" && state !== "unknown") {
    return <ReplayGuestGate state={state} />;
  }

  return (
    <>
      <HydrateAuth state={state} account={account} profiles={profiles} />
      <div className="relative min-h-dvh bg-surface">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0 opacity-100 dark:opacity-90 dark:invert"
          style={{
            backgroundImage: "url('/brand/doodles.svg')",
            backgroundRepeat: "repeat",
            backgroundSize: "280px auto",
          }}
        />
        <div className="relative z-10">
          <ReplayFlow />
        </div>
      </div>
    </>
  );
}
