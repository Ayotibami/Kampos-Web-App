"use client";

import { forwardRef } from "react";
import { Modal } from "@/components/ui/Modal";
import type { Gist } from "@/types";
import "./life.css";
import { LifeComposer, type LifeComposerHandle } from "./Composer";
import { LifeList, LifeSurface, countLabel } from "./LifeSurface";
import { useRealLife } from "./useRealLife";

/* The lively comment UI, wired to a gist. All of these read and write real
   comments through useRealLife. */

function useGistLife(gist: Gist | undefined, enabled = true) {
  return useRealLife({
    kind: "gist",
    id: gist?.gist_id,
    author: { avitag: gist?.avitag, name: gist?.first_name, imageUrl: gist?.image_url, campus: gist?.campus_tag, major: gist?.is_anonymous ? null : gist?.major_tag },
    total: Number(gist?.counts?.comments_count ?? 0),
    enabled,
  });
}

/** Phone: bottom sheet (80% tall, full height while typing). */
export function LifeCommentSheet({
  open,
  onClose,
  gist,
  autoFocusInput = true,
}: {
  open: boolean;
  onClose: () => void;
  gist: Gist | undefined;
  autoFocusInput?: boolean;
}) {
  const api = useGistLife(gist, open);
  return (
    <Modal open={open} onClose={onClose} variant="sheet">
      <LifeSurface api={api} variant="sheet" onClose={onClose} autoFocusInput={autoFocusInput} />
    </Modal>
  );
}

/** Desktop: side panel that fills its column. */
export function LifeCommentPanel({ gist }: { gist: Gist | undefined }) {
  const api = useGistLife(gist);
  return <LifeSurface api={api} variant="panel" />;
}

/** Gist page: heading + inline list (the page itself scrolls). */
export function LifeGistComments({ gist }: { gist: Gist | undefined }) {
  const api = useGistLife(gist);
  return (
    <div className="cl-scope cl-inline-list">
      <h2 className="px-1 font-nunito text-sm font-extrabold text-ink dark:text-white">
        {api.total > 0 ? (
          <>
            Comments
            <span className="ml-1.5 font-semibold text-muted dark:text-white/70">· {api.total}</span>
          </>
        ) : (
          countLabel(0)
        )}
      </h2>
      <div className="mt-3">
        <LifeList api={api} />
      </div>
    </div>
  );
}

/** Gist page (phone): the composer docked at the bottom of the screen. */
export const LifeGistComposer = forwardRef<LifeComposerHandle, { gist: Gist | undefined }>(function LifeGistComposer({ gist }, ref) {
  const api = useGistLife(gist);
  return (
    <div className="cl-scope cl-dock">
      <LifeComposer ref={ref} api={api} />
      <div className={`cl-toast${api.toast ? " show" : ""}`} role="status" aria-live="polite">
        {api.toast}
      </div>
    </div>
  );
});
