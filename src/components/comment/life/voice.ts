/**
 * Real microphone recording + playback helpers for voice-note comments.
 * Browser-only (MediaRecorder / Web Audio). Nothing is uploaded anywhere —
 * the recording lives in memory as a Blob behind an object URL until the
 * backend upload is wired later.
 */

export const MAX_VOICE_SECONDS = 30;
export const MIN_VOICE_SECONDS = 1;
export const WAVE_BARS = 32;

export type MicFailure = "denied" | "no-mic" | "unsupported" | "failed";

export class MicError extends Error {
  constructor(public reason: MicFailure) {
    super(reason);
  }
}

export function micMessage(reason: MicFailure): string {
  switch (reason) {
    case "denied":
      return "Mic is blocked. Allow the microphone for this site in your browser settings, then try again.";
    case "no-mic":
      return "No microphone found on this device.";
    case "unsupported":
      return "This browser can't record voice notes yet.";
    default:
      return "Couldn't start the microphone. Try again.";
  }
}

/** Best recording format this browser supports (webm/opus on Chrome+Firefox, mp4 on Safari). */
function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const wanted = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return wanted.find((m) => MediaRecorder.isTypeSupported(m));
}

export interface VoiceResult {
  url: string;
  /** the recording itself (uploaded as-is; the page may not re-read its own blob: link) */
  blob: Blob;
  dur: number;
  wave: number[];
  mime: string;
  size: number;
}

export interface Recorder {
  /** Stop and return the finished note (null if it was under the minimum length). */
  finish(): Promise<VoiceResult | null>;
  /** Throw the recording away and free the mic. */
  cancel(): void;
}

/** Squash a list of level samples into exactly `n` bars, stretched so quiet notes still look alive. */
export function toBars(samples: number[], n = WAVE_BARS): number[] {
  const src = samples.length ? samples : [0.3];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * src.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * src.length) / n));
    let peak = 0;
    for (let j = a; j < b && j < src.length; j++) peak = Math.max(peak, src[j]);
    out.push(peak);
  }
  const max = Math.max(...out, 0.01);
  return out.map((v) => Math.max(0.18, Math.min(1, (v / max) * 0.95)));
}

/**
 * Ask for the mic and start recording. `onLevel` fires ~9x a second with the
 * live loudness (0..1) of your voice — drives the moving bars while recording.
 */
export async function startRecorder(onLevel: (level: number) => void): Promise<Recorder> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new MicError("unsupported");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const name = (e as DOMException)?.name;
    if (name === "NotAllowedError" || name === "SecurityError") throw new MicError("denied");
    if (name === "NotFoundError" || name === "OverconstrainedError") throw new MicError("no-mic");
    throw new MicError("failed");
  }

  const mime = pickMime();
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    throw new MicError("unsupported");
  }

  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  /* live loudness via Web Audio */
  const AC: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const samples: number[] = [];
  if (AC) {
    try {
      ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      timer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        // rms is small for normal speech; boost so the bars move visibly
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 4.5);
        samples.push(lvl);
        onLevel(lvl);
      }, 110);
    } catch {
      ctx = null;
    }
  }

  const t0 = Date.now();
  rec.start(250);

  const release = () => {
    if (timer) clearInterval(timer);
    timer = null;
    stream.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => undefined);
  };

  return {
    finish: () =>
      new Promise<VoiceResult | null>((resolve) => {
        const dur = Math.min(MAX_VOICE_SECONDS, (Date.now() - t0) / 1000);
        rec.onstop = () => {
          release();
          if (dur < MIN_VOICE_SECONDS || chunks.length === 0) return resolve(null);
          const type = rec.mimeType || mime || "audio/webm";
          const blob = new Blob(chunks, { type });
          resolve({ url: URL.createObjectURL(blob), blob, dur: Math.round(dur), wave: toBars(samples), mime: type, size: blob.size });
        };
        if (rec.state !== "inactive") rec.stop();
        else rec.onstop?.(new Event("stop"));
      }),
    cancel: () => {
      rec.ondataavailable = null;
      rec.onstop = null;
      if (rec.state !== "inactive") rec.stop();
      release();
    },
  };
}
