/**
 * Go to another page with a FRESH page load instead of a soft in-app jump.
 *
 * Why this exists: next.config.ts tells the browser to remember each page's
 * result for 5 minutes (staleTimes.dynamic) so tab switching feels instant.
 * That memory also keeps "redirects". If the browser ever asked for /feed
 * while logged out, it remembered "/feed -> go to /login" - and after a real
 * login a soft jump to /feed replayed that old answer, bouncing the person
 * back to /login, which bounced them to /feed, and so on.
 *
 * A fresh page load starts with an empty memory, so it can't replay anything.
 * Use it only where the person's login status has just changed (log in, log
 * out, delete account) or where the app is correcting a wrong-page visit.
 * location.replace (not assign) so the Back button doesn't return to the page
 * they just left.
 */
export function hardNavigate(path: string) {
  window.location.replace(path);
}
