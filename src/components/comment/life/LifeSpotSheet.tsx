"use client";

import { Modal } from "@/components/ui/Modal";
import "./life.css";
import { LifeSurface } from "./LifeSurface";
import { useRealLife } from "./useRealLife";

/** Spot (video) comments, same lively UI as gists. `author` is whoever posted the spot. */
export function LifeSpotSheet({
  open,
  onClose,
  spotId,
  author,
}: {
  open: boolean;
  onClose: () => void;
  spotId: string | null;
  author?: { avitag?: string | null; name?: string | null; imageUrl?: string | null; campus?: string | null; major?: string | null };
}) {
  const api = useRealLife({ kind: "spot", id: spotId ?? undefined, author: author ?? {}, enabled: open });
  return (
    <Modal open={open} onClose={onClose} variant="sheet">
      <LifeSurface api={api} variant="sheet" onClose={onClose} autoFocusInput />
    </Modal>
  );
}
