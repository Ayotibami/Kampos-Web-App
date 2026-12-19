/**
 * Makes a video's thumbnail ("poster") on this device and uploads it as a
 * plain picture, so showing it never costs any video processing on the media
 * host. Purely a bonus: every step is time-limited and nothing here ever
 * throws — a post must never fail, or hang, because of its thumbnail.
 */
import type { ImageKitSignature } from "./imagekitUpload";

/** Longest side of the poster, in pixels — never scaled up. */
const POSTER_LONG_EDGE = 720;
const POSTER_QUALITY = 0.8;
const EXTRACT_TIMEOUT_MS = 8_000;
const UPLOAD_TIMEOUT_MS = 15_000;

export interface UploadedPoster {
  poster_url: string;
  poster_public_id: string;
}

function posterSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, POSTER_LONG_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function toJpeg(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob | null> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/jpeg", quality: POSTER_QUALITY });
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", POSTER_QUALITY));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

/** Decodes the exact frame with WebCodecs — rotation and HDR handled, no playback needed. */
async function frameFromDecoder(file: Blob, atSeconds: number): Promise<Blob | null> {
  if (typeof VideoDecoder === "undefined") return null;
  const { Input, BlobSource, CanvasSink, ALL_FORMATS } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    const size = posterSize(track.displayWidth, track.displayHeight);
    const sink = new CanvasSink(track, { ...size, fit: "fill" });
    const first = await track.getFirstTimestamp();
    const frame = (await sink.getCanvas(first + atSeconds)) ?? (await sink.getCanvas(first));
    return frame ? await toJpeg(frame.canvas) : null;
  } finally {
    input.dispose();
  }
}

/** For browsers without WebCodecs: load the clip in a hidden <video> and draw one frame. */
function frameFromPlayer(file: Blob, atSeconds: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(blob);
    };
    const timer = setTimeout(() => finish(null), EXTRACT_TIMEOUT_MS);

    const draw = () => {
      if (!video.videoWidth || !video.videoHeight) return finish(null);
      const size = posterSize(video.videoWidth, video.videoHeight);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return finish(null);
      try {
        ctx.drawImage(video, 0, 0, size.width, size.height);
        void toJpeg(canvas).then(finish, () => finish(null));
      } catch {
        finish(null);
      }
    };

    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = () => finish(null);
    // Always seek, even for "the first frame": iOS has nothing to draw until
    // a seek has actually landed.
    video.onloadeddata = () => {
      const end = Number.isFinite(video.duration) ? video.duration : atSeconds;
      video.currentTime = Math.min(Math.max(atSeconds, 0.001), Math.max(end - 0.001, 0.001));
    };
    video.onseeked = draw;
    video.src = url;
    video.load();
  });
}

/** A JPEG of the frame `atSeconds` into the clip, or null if this device can't produce one. */
export async function makeVideoPoster(file: Blob, atSeconds = 0): Promise<Blob | null> {
  try {
    const decoded = await withTimeout(frameFromDecoder(file, atSeconds), EXTRACT_TIMEOUT_MS);
    if (decoded && decoded.size > 0) return decoded;
    const played = await frameFromPlayer(file, atSeconds);
    return played && played.size > 0 ? played : null;
  } catch {
    return null;
  }
}

/** One attempt, hard time limit — a slow connection must not hold the post up for a thumbnail. */
export async function uploadPoster(poster: Blob, sig: ImageKitSignature): Promise<UploadedPoster | null> {
  try {
    const form = new FormData();
    form.append("file", poster, "poster.jpg");
    form.append("fileName", "poster.jpg");
    form.append("publicKey", sig.public_key);
    form.append("signature", sig.signature);
    form.append("expire", String(sig.expire));
    form.append("token", sig.token);
    form.append("folder", sig.folder);
    form.append("useUniqueFileName", "true");

    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), UPLOAD_TIMEOUT_MS);
    try {
      const res = await fetch(sig.upload_url, { method: "POST", body: form, signal: abort.signal });
      if (!res.ok) return null;
      const body = (await res.json()) as { url?: string; fileId?: string };
      return body.url && body.fileId ? { poster_url: body.url, poster_public_id: body.fileId } : null;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}
