"use client";

import { MediaImage } from "./MediaFrame";

/**
 * A profile image with a graceful degrade path, Twitter-style: a URL that's
 * still loading, or that fails to actually load (broken link, 404, CORS),
 * shows a plain grey circle rather than a blank flash, a placeholder
 * illustration, or the browser's broken-image icon. A profile with no picture
 * at all (the default for new students, and for everyone whose old Cloudinary
 * picture was cleared in the ImageKit move) shows the solid brand blue.
 */
export function Avatar({ src, className = "" }: { src?: string | null; className?: string }) {
  if (!src) return <div className={`h-full w-full bg-brand ${className}`} />;
  return <MediaImage src={src} alt="" className={`h-full w-full object-cover ${className}`} />;
}
