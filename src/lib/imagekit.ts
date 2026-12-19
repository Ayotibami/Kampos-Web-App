/**
 * ImageKit implementation of the media helpers `src/lib/media.ts` dispatches
 * to — the counterpart of `cloudinary.ts`. Same jobs, ImageKit's URL syntax:
 * transforms are a `?tr=` query (comma-separated), not a path segment.
 *
 * What differs from Cloudinary, deliberately:
 *  - No `f_auto,q_auto` equivalent is needed. ImageKit already serves the
 *    best format the browser's `Accept` header allows (WebP/AVIF) and
 *    optimises quality by default.
 *  - Video is played as the stored original (`orig-true`): new uploads are
 *    already small H.264 MP4 (shrunk on the device), and processing video is
 *    what the free plan meters. The processed `f-mp4` rendition is only the
 *    backup — except for an old server-side trim (`?tr=so-X,eo-Y` on the
 *    stored URL), which only exists in the processed rendition.
 */

const HOST = "ik.imagekit.io/";

export function isImageKitUrl(url: string): boolean {
  return url.includes(HOST);
}

/** Same widths as cloudinary.ts — they match the real rendered container widths of gist media. */
const RESPONSIVE_WIDTHS = [420, 620, 740, 1080, 1480] as const;

/** "4:3" → "4-3" (ImageKit's `ar-` syntax). */
const ar = (aspectRatio: string) => aspectRatio.replace(":", "-");

/** Applies an image transform, replacing any query already on the URL (images never carry one). */
function withTransform(url: string, tr: string): string {
  if (!isImageKitUrl(url)) return url;
  return `${url.split("?")[0]}?tr=${tr}`;
}

/** Content-aware crop to a fixed aspect ratio (`fo-auto` = ImageKit's smart-crop focus). */
export function imagekitSmartCrop(url: string, aspectRatio = "4:3"): string {
  return withTransform(url, `ar-${ar(aspectRatio)},w-1080,fo-auto`);
}

export function imagekitSrcSet(url: string, aspectRatio = "4:3"): string | undefined {
  if (!isImageKitUrl(url)) return undefined;
  return RESPONSIVE_WIDTHS.map((w) => `${withTransform(url, `ar-${ar(aspectRatio)},w-${w},fo-auto`)} ${w}w`).join(", ");
}

/** Never crops; `c-at_max` only ever scales DOWN to `maxWidth` (never up). */
export function imagekitFit(url: string, maxWidth = 1080): string {
  return withTransform(url, `w-${maxWidth},c-at_max`);
}

export function imagekitFitSrcSet(url: string): string | undefined {
  if (!isImageKitUrl(url)) return undefined;
  return RESPONSIVE_WIDTHS.map((w) => `${withTransform(url, `w-${w},c-at_max`)} ${w}w`).join(", ");
}

/**
 * H.264 MP4 made by ImageKit (`f-mp4`) — metered video processing. An
 * upload's plain URL keeps its original codec (an iPhone HEVC clip stays
 * HEVC, which many Android/Chrome devices can't play); this converts it. A
 * trim already in `tr` is kept: the format is merged in, never replacing it.
 */
function processed(url: string): string {
  const [base, query = ""] = url.split("?");
  const params = new URLSearchParams(query);
  const tr = (params.get("tr") ?? "").split(",").filter((t) => t && t !== "orig-true");
  if (!tr.some((t) => t.startsWith("f-"))) tr.push("f-mp4");
  params.set("tr", tr.join(","));
  return `${base}?${params.toString().replace(/%2C/g, ",").replace(/%3A/g, ":")}`;
}

/** The upload exactly as stored — no processing, so it never touches the video quota. */
function original(url: string): string {
  return `${url.split("?")[0]}?tr=orig-true`;
}

/** True for a URL carrying a server-side trim (start/end offset or duration). */
function isTrimmed(url: string): boolean {
  const tr = new URLSearchParams(url.split("?")[1] ?? "").get("tr") ?? "";
  return tr.split(",").some((t) => /^(so|eo|du)-/.test(t));
}

/** What a video should be played from. Safe to apply twice. */
export function imagekitVideo(url: string): string {
  if (!isImageKitUrl(url)) return url;
  return isTrimmed(url) ? processed(url) : original(url);
}

/**
 * What to try if that fails: the converted copy for a clip this device can't
 * decode, or — for a trimmed clip whose processing is refused — the untrimmed
 * original. Pass the stored URL (or `imagekitVideo`'s result), not one already
 * fallen back to. Null when there is nothing else to try.
 */
export function imagekitVideoFallback(url: string): string | null {
  if (!isImageKitUrl(url)) return null;
  return isTrimmed(url) ? original(url) : processed(url);
}
