/**
 * Direct browser → ImageKit upload. The ImageKit counterpart of
 * `uploadToCloudinaryDirect`: the backend signs a one-time token (see the
 * `.../media/signature` endpoints), the browser posts the file straight to
 * ImageKit, and the file's bytes never touch this app's server or its
 * Next.js proxy. Same XHR (real upload progress), same retry policy.
 *
 * The result is normalised to the Cloudinary-shaped `MediaUploadResult` every
 * store already reads (`secure_url`, `public_id`, ...), so nothing downstream
 * knows or cares which provider took the upload. `public_id` is ImageKit's
 * `fileId` — what deleting needs. `duration` is left undefined on purpose:
 * the backend re-reads size/duration/dimensions from ImageKit itself in
 * `finalize` and never trusts the browser's copy for ImageKit uploads.
 */
import { CloudinaryUploadError, type CloudinaryUploadResult } from "./cloudinary";

export interface ImageKitSignature {
  provider: "imagekit";
  upload_url: string;
  public_key: string;
  token: string;
  expire: number;
  signature: string;
  folder: string;
}

// Same policy as the Cloudinary uploader: only network-level failures and the
// provider's own 5xx are retried; a 4xx (bad signature, invalid file, too
// large) is deterministic and retrying just wastes the user's data.
const MAX_UPLOAD_ATTEMPTS = 3;
// No bytes sent for this long = the attempt is dead, not just slow.
const STALL_TIMEOUT_MS = 60_000;
const STALL_CHECK_INTERVAL_MS = 5_000;
const UPLOAD_RETRY_BASE_DELAY_MS = 1000;

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i;

function resourceTypeOf(file: Blob, filename: string): "image" | "video" {
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("image/")) return "image";
  return VIDEO_EXT.test(filename) ? "video" : "image";
}

export function uploadToImageKitDirect(
  file: Blob,
  filename: string,
  sig: ImageKitSignature,
  onProgress?: (percent: number) => void,
): Promise<CloudinaryUploadResult> {
  const resource_type = resourceTypeOf(file, filename);

  const attempt = (attemptNumber: number): Promise<CloudinaryUploadResult> =>
    new Promise((resolve, reject) => {
      const retry = (fallback: () => void) => {
        if (attemptNumber >= MAX_UPLOAD_ATTEMPTS - 1) {
          fallback();
          return;
        }
        onProgress?.(0);
        setTimeout(
          () => attempt(attemptNumber + 1).then(resolve, reject),
          UPLOAD_RETRY_BASE_DELAY_MS * 2 ** attemptNumber,
        );
      };

      // A fresh FormData per attempt — a body can't be safely reused after a
      // failed send. A retry reuses the same signed token (there's no way to
      // mint another without a round trip to our backend); if ImageKit had in
      // fact already accepted the first try and only the response was lost,
      // the retry may be refused as a duplicate and surface as an error, with
      // that one file orphaned on ImageKit. Rare, and no worse than a failure.
      const form = new FormData();
      form.append("file", file, filename);
      form.append("fileName", filename);
      form.append("publicKey", sig.public_key);
      form.append("signature", sig.signature);
      form.append("expire", String(sig.expire));
      form.append("token", sig.token);
      form.append("folder", sig.folder);
      form.append("useUniqueFileName", "true");

      const xhr = new XMLHttpRequest();
      xhr.open("POST", sig.upload_url);
      xhr.timeout = 5 * 60 * 1000;

      // A connection that's technically open but moving no bytes (a dead
      // mobile signal) would otherwise sit here until the 5-minute timeout
      // above, three attempts in a row, with nothing on screen to say so.
      // If not a single byte goes out for STALL_TIMEOUT_MS, give up on this
      // attempt and let the normal retry path take over. It stops watching
      // the moment the body is fully sent — ImageKit's own processing time
      // after that (a big video) is not a stall.
      let stalled = false;
      let lastActivity = Date.now();
      const watchdog = setInterval(() => {
        if (Date.now() - lastActivity > STALL_TIMEOUT_MS) {
          stalled = true;
          xhr.abort();
        }
      }, STALL_CHECK_INTERVAL_MS);

      xhr.upload.onprogress = (e) => {
        lastActivity = Date.now();
        if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.upload.onload = () => clearInterval(watchdog);
      xhr.onabort = () => {
        clearInterval(watchdog);
        if (stalled) retry(() => reject(new CloudinaryUploadError("Upload stalled — check your connection")));
      };
      xhr.onload = () => {
        clearInterval(watchdog);
        let body: { message?: string; url?: string; fileId?: string; size?: number; width?: number; height?: number } = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* fall through to the status-based branch below */
        }
        if (xhr.status >= 200 && xhr.status < 300 && body.url && body.fileId) {
          resolve({
            secure_url: body.url,
            public_id: body.fileId,
            resource_type,
            bytes: typeof body.size === "number" ? body.size : file.size,
            width: typeof body.width === "number" ? body.width : undefined,
            height: typeof body.height === "number" ? body.height : undefined,
          });
        } else {
          // Provider validation reasons ("file size too large", ...) are
          // genuinely useful to the person who picked that exact file, so
          // they're shown as-is; a bare status code never is.
          if (!body.message) console.error(`Media upload failed with status ${xhr.status}`);
          const message = body.message || "The upload didn't go through — please try again.";
          if (xhr.status >= 500) retry(() => reject(new CloudinaryUploadError(message)));
          else reject(new CloudinaryUploadError(message));
        }
      };
      xhr.onerror = () => {
        clearInterval(watchdog);
        retry(() => reject(new CloudinaryUploadError("Network error while uploading")));
      };
      xhr.ontimeout = () => {
        clearInterval(watchdog);
        retry(() => reject(new CloudinaryUploadError("Upload timed out")));
      };
      xhr.send(form);
    });

  return attempt(0);
}
