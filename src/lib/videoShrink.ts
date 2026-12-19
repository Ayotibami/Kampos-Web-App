/**
 * Shrinks a picked/recorded video in the browser BEFORE it is uploaded.
 *
 * A phone clip is huge for what this app shows: a one-minute iPhone video is
 * 60–170 MB (1080p/4K, 30–60 fps, 20+ Mbps, often HEVC). Re-encoding it to a
 * phone-screen-sized H.264 MP4 makes the upload many times faster on weak
 * mobile data, saves hosting bandwidth/storage, and — the reason this exists —
 * means every stored video is already H.264, so the host never has to
 * transcode it for playback. (ImageKit's free plan meters that transcoding
 * and goes dark when it is used up.)
 *
 * It can also bake in a trim, so a Spot's start/end no longer needs a
 * server-side (metered) trim at playback time.
 *
 * Never worse than today, never blocks a post: anything it can't safely
 * improve — a browser without WebCodecs, an undecodable codec, an input that
 * is already small H.264, an encode that errored or stalled, an output that
 * didn't come out sane or smaller — hands back the ORIGINAL file unchanged,
 * so a caller can always just use whatever comes back. The only thing it
 * throws is an AbortError when the caller's own signal is aborted.
 *
 * `mediabunny` (built on the browser's WebCodecs) is imported lazily, so
 * people who never post a video never download it.
 */

/** Longest side / shortest side caps, in px. 720p is sharp on any phone screen. */
export const VIDEO_MAX_SHORT_EDGE = 720;
export const VIDEO_MAX_LONG_EDGE = 1280;
/** Frame-rate cap. 60 fps phone video doubles the size for no visible gain here. */
export const VIDEO_MAX_FPS = 30;
/** Audio is stream-copied when already AAC, otherwise re-encoded at this rate. */
const AUDIO_BITRATE = 96_000;
/** Bits per pixel per frame for the video encode: ~2.5 Mbps at 720p30. */
const BITS_PER_PIXEL = 0.09;
const MIN_VIDEO_BITRATE = 600_000;
const MAX_VIDEO_BITRATE = 3_500_000;
/** Decoding/encoding something enormous can exhaust a phone's memory — let the
 * caller's normal size check deal with it instead of trying. */
const MAX_INPUT_BYTES = 600 * 1024 * 1024;
/** No progress at all for this long means the encoder is stuck — give up. */
const STALL_MS = 30_000;
/** Absolute ceiling on one shrink, however slowly it is progressing. */
const HARD_LIMIT_MS = 6 * 60_000;
/** Once there is a trustworthy rate, a shrink projected to take longer than this
 * is abandoned (the original uploads instead) — a weak phone grinding through a
 * long 4K clip shouldn't make someone wait ten minutes before they can post. */
const MAX_PROJECTED_MS = 3 * 60_000;
/** Don't project from the first instants — rates are noisy while the codecs spin up. */
const PROJECT_AFTER_MS = 5_000;
const PROJECT_AFTER_FRACTION = 0.03;
/** Converting a non-MP4/non-H.264 source may grow the file by at most this factor. */
const MAX_GROWTH_WHEN_CONVERTING = 1.6;
/** Output length must match the expected length within this (seconds, or fraction). */
const DURATION_TOLERANCE_SECONDS = 1.5;
const DURATION_TOLERANCE_FRACTION = 0.05;

export type ShrinkVideoOptions = {
  /** File name to base the output name on (needed for a recorded Blob, which has none). */
  name?: string;
  /** Keep only this window of the source (seconds). Baked into the output on success. */
  trim?: { start: number; end: number };
  /** 0–1, called as the encode advances. */
  onProgress?: (fraction: number) => void;
  /** Abort a shrink in flight; makes shrinkVideo reject with an AbortError. */
  signal?: AbortSignal;
};

export type ShrinkVideoResult = {
  /** The video to upload: the shrunk MP4, or the untouched original. */
  file: File;
  /** True when `file` is a re-encode (false means the original came back as-is). */
  changed: boolean;
  /** True when the requested trim is already baked into `file`. When a trim was
   * requested and this is false, the caller must still apply it some other way. */
  trimApplied: boolean;
  /** Why the original came back unchanged (for logs/diagnostics). Unset when it did change. */
  reason?: SkipReason;
};

export type SkipReason =
  | 'unsupported-browser'
  | 'too-large-to-try'
  | 'module-load-failed'
  | 'no-video-track'
  | 'cannot-decode'
  | 'unreadable'
  | 'already-lean'
  | 'conversion-invalid'
  | 'would-lose-audio'
  | 'encode-failed'
  | 'too-slow'
  | 'bad-output'
  | 'not-smaller';

/** True if this browser can decode and encode video with WebCodecs at all. */
export function canShrinkVideo(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof VideoEncoder !== "undefined" &&
    typeof VideoDecoder !== "undefined" &&
    typeof VideoFrame !== "undefined"
  );
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Output size: fit inside the caps, never upscale, keep the aspect ratio. */
export function targetSize(width: number, height: number): { width: number; height: number; scaled: boolean } {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  const scale = Math.min(1, VIDEO_MAX_SHORT_EDGE / short, VIDEO_MAX_LONG_EDGE / long);
  if (scale >= 1) return { width: even(width), height: even(height), scaled: false };
  return { width: even(width * scale), height: even(height * scale), scaled: true };
}

/** Video bitrate for an output of this size and frame rate. */
export function targetVideoBitrate(width: number, height: number, fps: number): number {
  const raw = width * height * Math.min(fps, VIDEO_MAX_FPS) * BITS_PER_PIXEL;
  return Math.round(Math.min(MAX_VIDEO_BITRATE, Math.max(MIN_VIDEO_BITRATE, raw)));
}

function outputName(file: Blob, name: string | undefined): string {
  const base = (name || (file instanceof File ? file.name : "") || "video").replace(/\.[^./\\]+$/, "");
  return `${base || "video"}.mp4`;
}

function abortError(): DOMException {
  return new DOMException("Video shrink aborted", "AbortError");
}

export async function shrinkVideo(source: File | Blob, opts: ShrinkVideoOptions = {}): Promise<ShrinkVideoResult> {
  const original = source instanceof File ? source : new File([source], opts.name || "video", { type: source.type });
  const keep = (reason: SkipReason): ShrinkVideoResult => ({ file: original, changed: false, trimApplied: false, reason });
  const { signal, onProgress } = opts;

  if (signal?.aborted) throw abortError();
  if (!canShrinkVideo()) return keep("unsupported-browser");
  if (original.size === 0 || original.size > MAX_INPUT_BYTES) return keep("too-large-to-try");

  const trim = opts.trim && opts.trim.end > opts.trim.start ? opts.trim : undefined;

  let mb: typeof import("mediabunny");
  try {
    mb = await import("mediabunny");
  } catch {
    return keep("module-load-failed"); // chunk failed to load (offline, etc.) — just upload as-is
  }
  if (signal?.aborted) throw abortError();

  const { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS } = mb;

  let input: InstanceType<typeof Input> | null = null;
  let verify: InstanceType<typeof Input> | null = null;
  let conversion: Awaited<ReturnType<typeof Conversion.init>> | null = null;
  let stallTimer: ReturnType<typeof setInterval> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    input = new Input({ source: new BlobSource(original), formats: ALL_FORMATS });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) return keep("no-video-track");
    if (!(await videoTrack.canDecode())) return keep("cannot-decode"); // e.g. HEVC on a browser with no HEVC decoder

    const srcW = videoTrack.displayWidth;
    const srcH = videoTrack.displayHeight;
    if (!(srcW > 0 && srcH > 0)) return keep("unreadable");

    const sourceDuration = await input.computeDuration();
    if (!(sourceDuration > 0)) return keep("unreadable");
    const stats = await videoTrack.computePacketStats(120);
    const srcFps = Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > 0 ? stats.averagePacketRate : 30;

    const size = targetSize(srcW, srcH);
    const outFps = Math.min(srcFps, VIDEO_MAX_FPS);
    const bitrate = targetVideoBitrate(size.width, size.height, outFps);

    // Already a lean H.264 MP4 and nothing to trim → nothing to gain, leave it.
    if (!trim) {
      const overallBps = (original.size * 8) / sourceDuration;
      const lean =
        original.type === "video/mp4" &&
        videoTrack.codec === "avc" &&
        !size.scaled &&
        srcFps <= VIDEO_MAX_FPS + 0.5 &&
        overallBps <= (bitrate + AUDIO_BITRATE) * 1.6;
      if (lean) return keep("already-lean");
    }

    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }), // moov up front → streams/seeks from the first byte
      target: new BufferTarget(),
    });

    const sourceHasAudio = (await input.getPrimaryAudioTrack()) !== null;

    conversion = await Conversion.init({
      input,
      output,
      trim,
      showWarnings: false,
      video: {
        width: size.width,
        height: size.height,
        fit: "fill",
        codec: "avc",
        bitrate,
        // Only touch the frame rate when it is genuinely above the cap — resampling
        // a variable-frame-rate phone clip that is already ≤30 fps buys nothing.
        ...(srcFps > VIDEO_MAX_FPS + 0.5 ? { frameRate: VIDEO_MAX_FPS } : {}),
        keyFrameInterval: 2,
        forceTranscode: true,
      },
      // AAC (what phones record) is copied untouched; anything else becomes AAC
      // so the MP4 plays on every device.
      audio: (track) => (track.codec === "aac" ? {} : { codec: "aac" as const, bitrate: AUDIO_BITRATE }),
    });

    if (!conversion.isValid) return keep("conversion-invalid");
    // Dropping the soundtrack silently would be worse than not shrinking at all.
    const lostAudio = conversion.discardedTracks.some((d) => d.track.isAudioTrack() && d.reason !== "discarded_by_user");
    if (lostAudio) return keep("would-lose-audio");

    // ---- run it, watching for aborts and stalls ---------------------------------
    const startedAt = Date.now();
    let lastProgressAt = startedAt;
    let lastFraction = 0;
    let tooSlow = false;
    let cancelRequested = false;
    const cancelOnce = () => {
      if (cancelRequested) return;
      cancelRequested = true;
      void conversion?.cancel().catch(() => {});
    };
    conversion.onProgress = (fraction) => {
      lastProgressAt = Date.now();
      lastFraction = fraction;
      onProgress?.(Math.min(1, Math.max(0, fraction)));
    };
    stallTimer = setInterval(() => {
      const now = Date.now();
      const elapsed = now - startedAt;
      const projected = lastFraction >= PROJECT_AFTER_FRACTION ? elapsed / lastFraction : 0;
      if (elapsed > PROJECT_AFTER_MS && projected > MAX_PROJECTED_MS) tooSlow = true;
      if (tooSlow || now - lastProgressAt > STALL_MS || elapsed > HARD_LIMIT_MS) cancelOnce();
    }, 2_000);
    if (signal) {
      onAbort = cancelOnce;
      signal.addEventListener("abort", onAbort, { once: true });
    }

    try {
      await conversion.execute();
    } catch {
      if (signal?.aborted) throw abortError();
      return keep(tooSlow ? "too-slow" : "encode-failed"); // errored, stalled or too slow → upload the original
    }
    if (signal?.aborted) throw abortError();

    const buffer = output.target.buffer;
    if (!buffer || buffer.byteLength === 0) return keep("bad-output");
    const blob = new Blob([buffer], { type: "video/mp4" });

    // ---- never trust the output blindly ----------------------------------------
    const expectedDuration = trim ? Math.min(trim.end, sourceDuration) - Math.max(trim.start, 0) : sourceDuration;
    verify = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const outVideo = await verify.getPrimaryVideoTrack();
    if (!outVideo || outVideo.codec !== "avc") return keep("bad-output");
    const outAudio = await verify.getPrimaryAudioTrack();
    if (sourceHasAudio && !outAudio) return keep("bad-output");
    const outDuration = await verify.computeDuration();
    const tolerance = Math.max(DURATION_TOLERANCE_SECONDS, expectedDuration * DURATION_TOLERANCE_FRACTION);
    if (!(Math.abs(outDuration - expectedDuration) <= tolerance)) return keep("bad-output");

    // A plain (untrimmed) re-encode of a file that is ALREADY an H.264 MP4 must
    // actually be smaller. A different container/codec (WebM from an Android
    // recorder, HEVC from an iPhone) is converted even if the MP4 is a bit
    // bigger — one format that plays everywhere is the point — but never if it
    // balloons.
    if (!trim) {
      const alreadyAvcMp4 = original.type === "video/mp4" && videoTrack.codec === "avc";
      const limit = alreadyAvcMp4 ? original.size * 0.95 : original.size * MAX_GROWTH_WHEN_CONVERTING;
      if (blob.size >= limit) return keep("not-smaller");
    }

    onProgress?.(1);
    return {
      file: new File([blob], outputName(original, opts.name), { type: "video/mp4", lastModified: Date.now() }),
      changed: true,
      trimApplied: !!trim,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    if (signal?.aborted) throw abortError();
    return keep("unreadable");
  } finally {
    if (stallTimer) clearInterval(stallTimer);
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
    try {
      input?.dispose();
      verify?.dispose();
    } catch {
      /* already gone */
    }
  }
}
