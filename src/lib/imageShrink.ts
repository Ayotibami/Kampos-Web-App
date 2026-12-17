/**
 * Shrinks a picked photo in the browser BEFORE it's uploaded.
 *
 * Phone cameras produce 5–12 MB photos at 4000+ px — far more than any screen
 * in this app shows. Re-encoding at a sane size makes the upload many times
 * faster on weak mobile data and saves hosting bandwidth. It also strips the
 * hidden EXIF block (GPS location, camera serial) a phone embeds in every
 * photo, since a canvas re-encode carries none of it over.
 *
 * Never makes things worse: anything it can't safely improve (GIFs, files
 * already small, unreadable/unsupported images, or a re-encode that didn't
 * actually come out smaller) is returned UNCHANGED, so the caller can always
 * just use whatever comes back.
 */

/** Longest side, in px. Plenty for a phone screen at 3x density. */
export const SHRINK_MAX_EDGE = 2560;
/** JPEG quality, 0–1. */
export const SHRINK_QUALITY = 0.82;
/** Under this and already within SHRINK_MAX_EDGE there's nothing worth gaining. */
const SKIP_BELOW_BYTES = 800 * 1024;
/** Decoding a truly enormous image can exhaust a phone's memory — let the
 * caller's normal size check reject these instead of trying. */
const MAX_INPUT_BYTES = 40 * 1024 * 1024;

const SHRINKABLE = new Set(["image/jpeg", "image/png", "image/webp"]);

type Decoded = { source: CanvasImageSource; width: number; height: number; release: () => void };

async function decode(file: Blob): Promise<Decoded | null> {
  // createImageBitmap applies the photo's EXIF rotation when asked, so a
  // portrait phone photo isn't saved sideways.
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close() };
    } catch {
      /* fall through to the <img> path */
    }
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        release: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** True if any pixel is not fully opaque — a JPEG re-encode would turn that
 * transparency into solid black, so those images stay PNG. */
function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) return true;
  }
  return false;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function renamed(name: string, ext: string): string {
  const base = name.replace(/\.[^./\\]+$/, "") || "photo";
  return `${base}.${ext}`;
}

export async function shrinkImage(file: File): Promise<File> {
  try {
    if (!SHRINKABLE.has(file.type)) return file;
    if (file.size > MAX_INPUT_BYTES) return file;

    const decoded = await decode(file);
    if (!decoded) return file;
    const { source, width, height, release } = decoded;

    try {
      if (!width || !height) return file;
      const scale = Math.min(1, SHRINK_MAX_EDGE / Math.max(width, height));
      if (scale === 1 && file.size <= SKIP_BELOW_BYTES) return file;

      const outW = Math.max(1, Math.round(width * scale));
      const outH = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d", { willReadFrequently: file.type !== "image/jpeg" });
      if (!ctx) return file;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, outW, outH);

      const transparent = file.type !== "image/jpeg" && hasTransparency(ctx, outW, outH);
      const blob = transparent
        ? await toBlob(canvas, "image/png")
        : await toBlob(canvas, "image/jpeg", SHRINK_QUALITY);
      canvas.width = 0;
      canvas.height = 0;

      if (!blob || blob.size === 0) return file;
      // Only worth swapping if it's genuinely lighter.
      if (blob.size >= file.size) return file;
      return new File([blob], renamed(file.name, transparent ? "png" : "jpg"), {
        type: transparent ? "image/png" : "image/jpeg",
        lastModified: Date.now(),
      });
    } finally {
      release();
    }
  } catch {
    return file;
  }
}
