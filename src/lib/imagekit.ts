/**
 * ImageKit implementation of the media helpers `src/lib/media.ts` dispatches
 * to — the counterpart of `cloudinary.ts`. Same jobs, ImageKit's URL syntax:
 * transforms are a `?tr=` query (comma-separated), not a path segment.
 *
 * What differs from Cloudinary, deliberately:
 *  - No `f_auto,q_auto` equivalent is needed. ImageKit already serves the
 *    best format the browser's `Accept` header allows (WebP/AVIF) and
 *    optimises quality by default.
 *  - Video DOES need a transform for codec negotiation: the plain URL serves
 *    the upload's original codec (HEVC stays HEVC), so `imagekitVideo` adds
 *    `f-mp4`. It must merge into, never strip, the query — a Spot's trim
 *    lives in `?tr=so-X,eo-Y` on the stored URL.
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
 * Forces H.264 MP4 delivery (`f-mp4`). Verified live: ImageKit serves an
 * upload's ORIGINAL codec at its plain URL — an iPhone HEVC clip stays HEVC
 * (it plays on iOS/Safari but not on Firefox or many Android/Chrome
 * devices) — while `?tr=f-mp4` returns H.264, supports range requests
 * (seeking) and is smaller. A Spot's trim (`so-X,eo-Y`) already lives in the
 * stored URL's `tr`, so the transform is merged into it, never replaced.
 */
export function imagekitVideo(url: string): string {
  if (!isImageKitUrl(url)) return url;
  const [base, query = ""] = url.split("?");
  const params = new URLSearchParams(query);
  const tr = (params.get("tr") ?? "").split(",").filter(Boolean);
  if (!tr.some((t) => t.startsWith("f-"))) tr.push("f-mp4");
  params.set("tr", tr.join(","));
  return `${base}?${params.toString().replace(/%2C/g, ",").replace(/%3A/g, ":")}`;
}

/**
 * The upload exactly as stored — no processing. ImageKit serves `?tr=orig-true`
 * without touching its video-processing quota, which is why it's the safety
 * net when a `f-mp4` (or plain) request is refused with
 * `ELIMIT - Video transformations limit exceeded`: the original codec is
 * whatever the phone recorded (an iPhone's HEVC may not decode everywhere),
 * but a clip that plays for most people beats one that plays for nobody.
 */
export function imagekitVideoOriginal(url: string): string {
  if (!isImageKitUrl(url)) return url;
  return `${url.split("?")[0]}?tr=orig-true`;
}
