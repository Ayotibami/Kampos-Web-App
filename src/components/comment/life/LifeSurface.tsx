"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import "./life.css";
import { Illustration } from "@/components/brand/illustrations";
import { CommentItem } from "./CommentItem";
import { LifeComposer } from "./Composer";
import { XI } from "./parts";
import type { LifeApi } from "./types";
import type { LifeComment } from "./model";

/* ------------------------------------------------------------------ */
/* list: loading / error / empty / comments                            */
/* ------------------------------------------------------------------ */

function Skeleton() {
  return (
    <div aria-hidden>
      {[0, 1, 2].map((i) => (
        <div className="cl-skel" key={i}>
          <i style={{ width: 36, height: 36, borderRadius: "50%" }} />
          <i style={{ flex: 1, height: 64 + i * 8 }} />
        </div>
      ))}
    </div>
  );
}

export function LifeList({ api }: { api: LifeApi }) {
  if (api.status === "loading") return <Skeleton />;
  if (api.status === "error") {
    return (
      <div className="cl-empty">
        Couldn&apos;t load comments.
        <div>
          <button type="button" className="cl-more" onClick={api.retry}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (api.status === "empty") {
    return (
      <div className="cl-empty">
        <Illustration name="Commentmodal" className="h-28 w-auto opacity-80" />
        Nobody don talk yet. Talk your own na!
      </div>
    );
  }
  return (
    <>
      <ul>
        {api.tops.map((c) => (
          <CommentItem key={c.id} c={c} api={api} />
        ))}
      </ul>
      {api.hasMore ? (
        <button type="button" className="cl-more" onClick={api.loadMore} disabled={api.loadingMore}>
          {api.loadingMore ? "Loading…" : "Show more comments"}
        </button>
      ) : null}
    </>
  );
}

export function countLabel(total: number) {
  return total > 0 ? `${total} ${total === 1 ? "Comment" : "Comments"}` : "No comments";
}

function pinnedText(p: LifeComment) {
  switch (p.kind) {
    case "text":
      return p.text ?? "";
    case "gif":
      return "a GIF";
    case "voice":
      return "a voice note";
    case "big":
      return p.emoji ?? "";
    case "chip":
      return p.chip ?? "";
    default:
      return "a sticker";
  }
}

/* ------------------------------------------------------------------ */
/* the comment box: sheet (phone) or side panel (desktop)              */
/* ------------------------------------------------------------------ */

interface Fx {
  id: number;
  left: number;
  top: number;
  ch: string;
  dx: number;
  dy: number;
  r: number;
  spark: boolean;
}

/**
 * Header + pinned bar + list + composer + little celebration effects.
 * "sheet": 80%-height bottom sheet that grows to full height while the
 * keyboard is open (phones only). "panel": fills its parent (desktop side panel).
 */
export function LifeSurface({
  api,
  variant,
  onClose,
  autoFocusInput,
}: {
  api: LifeApi;
  variant: "sheet" | "panel";
  onClose?: () => void;
  autoFocusInput?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [vvh, setVvh] = useState<number | null>(null);
  const [mobile, setMobile] = useState(false);
  const [fx, setFx] = useState<Fx[]>([]);
  const fxId = useRef(0);

  /* ---------- "keyboard open → full height" (phones only) ---------- */
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const upd = () => setMobile(mq.matches);
    upd();
    mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const upd = () => setVvh(vv.height);
    upd();
    vv.addEventListener("resize", upd);
    return () => vv.removeEventListener("resize", upd);
  }, []);

  const full = variant === "sheet" && mobile && focused;
  const style: CSSProperties | undefined = full && vvh ? { height: vvh } : undefined;

  /* ---------- little effects ---------- */
  const burst = useCallback((el: Element | null, chars: string[], spark = false) => {
    const root = rootRef.current;
    if (!root || !el) return;
    const rr = root.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const n = spark ? 8 : 14;
    const made: Fx[] = Array.from({ length: n }, () => ({
      id: ++fxId.current,
      left: er.left - rr.left + (spark ? er.width / 2 : 60),
      top: er.top - rr.top + (spark ? er.height / 2 : 24),
      ch: chars[Math.floor(Math.random() * chars.length)],
      dx: (Math.random() - 0.5) * (spark ? 90 : 260),
      dy: spark ? -20 - Math.random() * 60 : -60 - Math.random() * 200,
      r: (Math.random() - 0.5) * 540,
      spark,
    }));
    setFx((f) => [...f, ...made]);
    const ids = new Set(made.map((m) => m.id));
    setTimeout(() => setFx((f) => f.filter((x) => !ids.has(x.id))), 1100);
  }, []);

  const onPosted = useCallback(
    (id: string, kind: string) => {
      setTimeout(() => {
        const el = rootRef.current?.querySelector(`[data-cid="${id}"]`);
        if (!el) return;
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        if (kind === "big") {
          const e = el.querySelector(".cl-big")?.textContent ?? "";
          burst(el, [Array.from(e)[0] ?? "✨", "✨", "🎉"]);
        } else if (kind === "sticker" || kind === "chip") {
          burst(el, ["✨", "⭐", "🎉"]);
        }
      }, 60);
    },
    [burst],
  );

  /* sparkles the moment the author hearts something */
  const allRef = useRef<Set<string> | null>(null);
  const liked = [...api.tops, ...api.tops.flatMap((t) => api.repliesOf(t.id))].filter((c) => c.authorLiked).map((c) => c.id);
  const likedKey = liked.join(",");
  useEffect(() => {
    const now = new Set(likedKey ? likedKey.split(",") : []);
    if (allRef.current) {
      now.forEach((id) => {
        if (!allRef.current!.has(id)) {
          setTimeout(() => burst(rootRef.current?.querySelector(`[data-cid="${id}"] .cl-stamp`) ?? null, ["✨", "❤️", "⭐"], true), 60);
        }
      });
    }
    allRef.current = now;
  }, [likedKey, burst]);

  // closing the box leaves any "Continue thread" view
  const resetRef = useRef(api.drillReset);
  useEffect(() => {
    resetRef.current = api.drillReset;
  });
  useEffect(() => () => resetRef.current(), []);

  const pinned = api.pinned;
  const jumpToPinned = () => {
    if (pinned) {
      scrollRef.current?.querySelector(`[data-cid="${pinned.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      api.showToast("📌 Pinned by the author");
    }
  };

  const dismissKeyboard = () => {
    const a = document.activeElement;
    if (a instanceof HTMLElement && rootRef.current?.contains(a) && a.tagName === "INPUT") a.blur();
  };

  return (
    <div ref={rootRef} className={`cl-root${variant === "panel" ? " cl-panel" : ""}${full ? " cl-full" : ""}`} style={style}>
      <div className="cl-doodle" aria-hidden />
      <div className="cl-col">
        <div className="cl-hd" onPointerDown={dismissKeyboard}>
          <span>{countLabel(api.total)}</span>
          {onClose ? (
            <button type="button" className="cl-x" onClick={onClose} aria-label="Close comments">
              <XI />
            </button>
          ) : null}
        </div>

        {pinned ? (
          <button type="button" className="cl-pinbar" onClick={jumpToPinned}>
            <span>
              📌 <b>{api.gistAuthor.name} pinned:</b> {pinnedText(pinned)}
            </span>
            <b>›</b>
          </button>
        ) : null}

        {api.drillTrail.length > 0 ? (
          <div className="cl-drillbar">
            <button type="button" className="bk" onClick={api.drillBack} aria-label="Back">
              ←
            </button>
            <button type="button" className="crumb" onClick={api.drillReset}>
              Comments
            </button>
            {api.drillTrail.map((d) => (
              <span key={d.id} className="cl-crumbs">
                <i>›</i>
                <b>{d.author.handle}</b>
              </span>
            ))}
          </div>
        ) : null}

        <div className="cl-scroll" ref={scrollRef as RefObject<HTMLDivElement>} onPointerDown={dismissKeyboard}>
          <LifeList api={api} />
        </div>

        <LifeComposer api={api} onFocusChange={setFocused} onPosted={onPosted} autoFocus={autoFocusInput} />
      </div>

      {fx.map((f) => (
        <span
          key={f.id}
          className={f.spark ? "cl-sparkle" : "cl-conf"}
          style={{ left: f.left, top: f.top, ["--dx" as string]: `${f.dx}px`, ["--dy" as string]: `${f.dy}px`, ["--r" as string]: `${f.r}deg` }}
          aria-hidden
        >
          {f.ch}
        </span>
      ))}

      <div className={`cl-toast${api.toast ? " show" : ""}`} role="status" aria-live="polite">
        {api.toast}
      </div>
    </div>
  );
}
