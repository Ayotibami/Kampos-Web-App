/**
 * Provider-neutral media layer — the only module the rest of the app should
 * import for delivery URLs and direct uploads. Components/stores never name a
 * specific host (Cloudinary, ImageKit), so swapping or mixing providers is a
 * change in here, not a hunt through every consumer.
 *
 * URL helpers dispatch on the URL's own host rather than a config flag,
 * because old and new media coexist during a migration: a gist can hold a
 * Cloudinary image and an ImageKit image at the same time, and each must be
 * transformed with its own provider's syntax. Anything that isn't a
 * recognised provider URL (GIFs attached from GIPHY, for instance) passes
 * through untouched.
 *
 * Uploads dispatch on `sig.provider`, i.e. whichever provider the backend
 * signed for (its MEDIA_PROVIDER setting) — so flipping that env var on the
 * backend moves new uploads with no frontend change.
 *
 * Adding a provider = one new file (like imagekit.ts) exposing the same
 * builders + a `case` in each function below. Nothing outside this file
 * needs to change.
 */
import {
  cloudinaryFit,
  cloudinaryFitSrcSet,
  cloudinarySmartCrop,
  cloudinarySrcSet,
  cloudinaryVideo,
  uploadToCloudinaryDirect,
  CloudinaryUploadError,
  type CloudinarySignature,
  type CloudinaryUploadResult,
} from "./cloudinary";
import {
  imagekitFit,
  imagekitFitSrcSet,
  imagekitSmartCrop,
  imagekitSrcSet,
  imagekitVideo,
  imagekitVideoFallback,
  isImageKitUrl,
} from "./imagekit";
import { uploadToImageKitDirect, type ImageKitSignature } from "./imagekitUpload";
import { makeVideoPoster, uploadPoster, type UploadedPoster } from "./videoPoster";

export type MediaProvider = "cloudinary" | "imagekit";

/** Which provider hosts this URL, or null for anything external/unknown. */
export function mediaProviderOf(url: string): MediaProvider | null {
  if (url.includes("res.cloudinary.com")) return "cloudinary";
  if (isImageKitUrl(url)) return "imagekit";
  return null;
}

/** Content-aware crop to a fixed aspect ratio (feed tiles). */
export function mediaSmartCrop(url: string, aspectRatio = "4:3"): string {
  switch (mediaProviderOf(url)) {
    case "cloudinary":
      return cloudinarySmartCrop(url, aspectRatio);
    case "imagekit":
      return imagekitSmartCrop(url, aspectRatio);
    default:
      return url;
  }
}

/** `srcset` for the smart-cropped variant; undefined when there's no real choice to offer. */
export function mediaSrcSet(url: string, aspectRatio = "4:3"): string | undefined {
  switch (mediaProviderOf(url)) {
    case "cloudinary":
      return cloudinarySrcSet(url, aspectRatio);
    case "imagekit":
      return imagekitSrcSet(url, aspectRatio);
    default:
      return undefined;
  }
}

/** Never-crop, only-scale-down delivery (shows the photo's real shape). */
export function mediaFit(url: string, maxWidth = 1080): string {
  switch (mediaProviderOf(url)) {
    case "cloudinary":
      return cloudinaryFit(url, maxWidth);
    case "imagekit":
      return imagekitFit(url, maxWidth);
    default:
      return url;
  }
}

/** `srcset` counterpart to `mediaFit`. */
export function mediaFitSrcSet(url: string): string | undefined {
  switch (mediaProviderOf(url)) {
    case "cloudinary":
      return cloudinaryFitSrcSet(url);
    case "imagekit":
      return imagekitFitSrcSet(url);
    default:
      return undefined;
  }
}

/** The second thing to try when `mediaVideo(url)` won't play, or null if there is none. */
export function mediaVideoFallback(url: string): string | null {
  return mediaProviderOf(url) === "imagekit" ? imagekitVideoFallback(url) : null;
}

/** Loaded, but with no picture — a codec the device can only half play (sound, black screen). */
export function videoHasNoPicture(video: HTMLVideoElement): boolean {
  return video.readyState >= 1 && video.videoWidth === 0;
}

/**
 * For a bare <video> playing `mediaVideo(url)` that failed: try the fallback,
 * then the first choice once more (a network blip fails both), then give up.
 * Returns false when there is nothing left to try.
 */
export function retryVideo(video: HTMLVideoElement, url: string, resume = false): boolean {
  const fallback = mediaVideoFallback(url);
  if (!fallback) return false;
  // The element can be reused for another clip — count tries per URL.
  if (video.dataset.retryFor !== url) {
    video.dataset.retryFor = url;
    video.dataset.retryStep = "0";
  }
  const step = Number(video.dataset.retryStep);
  if (step > 1) return false;
  video.dataset.retryStep = String(step + 1);
  video.src = step === 0 ? fallback : mediaVideo(url);
  video.load();
  if (resume || video.autoplay) void video.play().catch(() => {});
  return true;
}

/** Delivery-side codec/quality negotiation for video (e.g. iPhone HEVC → something Chrome can play). */
export function mediaVideo(url: string): string {
  switch (mediaProviderOf(url)) {
    case "cloudinary":
      return cloudinaryVideo(url);
    case "imagekit":
      return imagekitVideo(url);
    default:
      return url;
  }
}

/**
 * What the backend's `.../media/signature` endpoints hand back, discriminated
 * by `provider`. `provider` is optional on the Cloudinary shape so a backend
 * that predates the field (always Cloudinary) keeps working unchanged.
 */
export type MediaUploadSignature =
  | (CloudinarySignature & { provider?: "cloudinary" })
  | (ImageKitSignature & {
      /** Second one-time token, for the video's thumbnail. Absent from older backends. */
      poster?: ImageKitSignature;
    });

/** Normalised result of a finished direct upload (Cloudinary-shaped; ImageKit's is mapped onto it). */
export type MediaUploadResult = CloudinaryUploadResult;

/** A provider's own rejection reason (not a network failure) — shown as-is to the user. */
export const MediaUploadError = CloudinaryUploadError;

/**
 * A video upload with its own thumbnail: the frame is grabbed on this device
 * while the video uploads, then sent as a plain picture. `poster` is null
 * whenever that isn't possible (a photo, an older backend, a device that
 * can't decode the clip, a slow connection) — the backend then falls back to
 * its own thumbnail URL. Only the video upload itself can fail.
 */
export async function uploadMediaWithPoster(
  file: Blob,
  filename: string,
  sig: MediaUploadSignature,
  onProgress?: (percent: number) => void,
  posterAtSeconds = 0,
): Promise<{ result: MediaUploadResult; poster: UploadedPoster | null }> {
  const posterSig = sig.provider === "imagekit" && file.type.startsWith("video/") ? sig.poster : undefined;
  const frame = posterSig ? makeVideoPoster(file, posterAtSeconds) : null;
  const result = await uploadMediaDirect(file, filename, sig, onProgress);
  // Sent only once the video is safely up, so a failed video leaves no stray picture behind.
  const blob = frame ? await frame : null;
  const poster = blob && posterSig ? await uploadPoster(blob, posterSig) : null;
  return { result, poster };
}

/**
 * Uploads straight from the browser to whichever provider the backend signed
 * for — the file's bytes never pass through this app's own server/proxy.
 * Same retry + progress behaviour regardless of provider.
 */
export function uploadMediaDirect(
  file: Blob,
  filename: string,
  sig: MediaUploadSignature,
  onProgress?: (percent: number) => void,
): Promise<MediaUploadResult> {
  if (sig.provider === "imagekit") {
    return uploadToImageKitDirect(file, filename, sig, onProgress);
  }
  return uploadToCloudinaryDirect(file, filename, sig, onProgress);
}
