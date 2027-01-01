"use client";

import { useState } from "react";
import { Linkify } from "@/components/ui/Linkify";

const COMMENT_TRUNCATE_LENGTH = 200;

/** Collapses long comment bodies behind a "...more" toggle so one wall of
 * text can't push the rest of the thread out of view. Shared by the big
 * top-level bubble and the compact reply cards. */
export function CommentBody({ text, className = "text-sm" }: { text: string; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > COMMENT_TRUNCATE_LENGTH;
  const shown = expanded || !isLong ? text : text.slice(0, COMMENT_TRUNCATE_LENGTH).trimEnd();

  return (
    <p className={`whitespace-pre-wrap break-words font-nunito leading-relaxed text-ink/90 dark:text-white/90 ${className}`}>
      <Linkify text={shown} />
      {isLong && !expanded && "… "}
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="font-nunito font-semibold text-brand-accent hover:underline"
        >
          {expanded ? " less" : "more"}
        </button>
      )}
    </p>
  );
}
