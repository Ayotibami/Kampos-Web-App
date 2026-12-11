/**
 * ImageKit implementation of the media helpers `src/lib/media.ts` dispatches
 * to — the counterpart of `cloudinary.ts`. Same jobs, ImageKit's URL syntax:
 * transforms are a `?tr=` query (comma-separated), not a path segment.
 *
 * What differs from Cloudinary, deliberately:
 *  - No `f_auto,q_auto` equivalent is needed. ImageKit already serves the
 *    best format the browser's `Accept` header allows (WebP/AVIF) and
 *    optimises quality by default.
 *  - Video needs no transform at all for codec negotiation: ImageKit
 *    delivers an H.264 MP4 even for HEVC uploads (verified against a real
 *    iPhone-style `hvc1` clip), so `imagekitVideo` returns the URL as-is.
 *    Crucially it must NOT strip the query — a Spot's trim lives in
 *    `?tr=so-X,eo-Y` on the stored URL.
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

/** See the file header — H.264 comes for free, and the trim query must survive. */
export function imagekitVideo(url: string): string {
  return url;
}
