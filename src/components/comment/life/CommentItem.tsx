"use client";

import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Linkify } from "@/components/ui/Linkify";
import { threadColor } from "@/lib/commentTree";
import { avatarColour, emojiCount, gifById, type LifeAuthor, type LifeComment } from "./model";
import { BinI, ChipSticker, GifTile, HeartI, PinI, StickerFace, VoicePill } from "./parts";
import type { LifeApi } from "./types";

const isBare = (c: LifeComment) => c.kind === "sticker" || c.kind === "big" || c.kind === "chip";

/* ---------- avatar (photo if they have one, else a coloured initial) ---------- */

function Avatar({ author, style }: { author: LifeAuthor; style?: CSSProperties }) {
  return (
    <div className="cl-av" style={{ background: avatarColour(author.handle), ...style }}>
      {author.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={author.imageUrl} alt="" className="cl-avimg" draggable={false} />
      ) : (
        author.handle[0]?.toUpperCase()
      )}
    </div>
  );
}

function NameLink({ author, children }: { author: LifeAuthor; children: ReactNode }) {
  // Real profiles live at /{avitag}. Handles with no profile stay plain text.
  return author.href ? (
    <Link href={author.href} className="cl-l">
      {children}
    </Link>
  ) : (
    <div className="cl-l">{children}</div>
  );
}

/* ---------- body of a comment, by type ---------- */

function Sticker({ children }: { children: ReactNode }) {
  const [spin, setSpin] = useState(false);
  // The big "slam" entrance plays once on arrival, then the sticker settles
  // (so hovering it later can never replay the oversized entrance over its neighbours).
  const [done, setDone] = useState(false);
  return (
    <span
      className={`cl-stk${done ? " done" : ""}${spin ? " spin" : ""}`}
      role="img"
      onClick={() => done && setSpin(true)}
      onAnimationEnd={(e) => {
        if (e.animationName === "cl-slam") setDone(true);
        if (e.animationName === "cl-spinr") setSpin(false);
      }}
    >
      {children}
    </span>
  );
}

const TRUNCATE_AT = 200;

/** Text with clickable links; long ones fold behind "…more" so one wall of text can't push the thread away. */
function TextBody({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > TRUNCATE_AT;
  const shown = open || !long ? text : text.slice(0, TRUNCATE_AT).trimEnd();
  return (
    <p className="cl-txt" style={{ whiteSpace: "pre-wrap" }}>
      <Linkify text={shown} />
      {long && !open ? "… " : null}
      {long ? (
        <button type="button" className="cl-more-t" onClick={() => setOpen((v) => !v)}>
          {open ? " less" : "more"}
        </button>
      ) : null}
    </p>
  );
}

function Body({ c, api }: { c: LifeComment; api: LifeApi }) {
  switch (c.kind) {
    case "text":
      return <TextBody text={c.text ?? ""} />;
    case "gif": {
      const g = gifById(c.gifId);
      const title = c.gifTitle || g.title;
      return (
        <>
          {c.gifUrl ? (
            <GifTile url={c.gifUrl} title={title} w={c.gifW} h={c.gifH} caption={c.text ? undefined : title || undefined} />
          ) : (
            <GifTile gif={g} caption={c.text ? undefined : g.title} />
          )}
          {c.text ? <TextBody text={c.text} /> : null}
        </>
      );
    }
    case "voice":
      return (
        <VoicePill
          comment={c}
          colour={avatarColour(c.author.handle)}
          active={api.playing?.id === c.id}
          playing={api.playing?.id === c.id && !api.playing.paused}
          pos={api.playing?.id === c.id ? api.playing.pos : 0}
          onSeek={(f) => api.seek(c.id, f)}
          speed={api.speeds[c.id] ?? 1}
          onToggle={() => api.togglePlay(c.id)}
          onSpeed={() => api.cycleSpeed(c.id)}
        />
      );
    case "big":
      return <span className={`cl-big s${emojiCount(c.emoji ?? "")}`}>{c.emoji}</span>;
    case "sticker":
      return (
        <Sticker>
          {c.sticker ? (
            <StickerFace sticker={c.sticker} />
          ) : c.stickerUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="cl-gstk" src={c.stickerUrl} alt={c.stickerTitle || "Sticker"} draggable={false} />
          ) : null}
        </Sticker>
      );
    case "chip":
      return (
        <Sticker>
          <ChipSticker chip={c.chip ?? ""} />
        </Sticker>
      );
  }
}

/* ---------- "author liked this" stamp ---------- */

function Stamp({ api }: { api: LifeApi }) {
  const a = api.gistAuthor;
  return (
    <div className="cl-stamp" aria-label={`${a.name} liked this`} title={`${a.name} liked this`}>
      <span className="a" style={{ background: avatarColour(a.name) }}>
        {a.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={a.imageUrl} alt="" className="cl-avimg" draggable={false} />
        ) : (
          a.name[0]?.toUpperCase()
        )}
      </span>
      <span className="h">
        <HeartI />
      </span>
    </div>
  );
}

/* ---------- action row: heart · Respond o · pin (author) · delete ---------- */

function Actions({ c, api, drillOnReply = false }: { c: LifeComment; api: LifeApi; drillOnReply?: boolean }) {
  const under = api.repliesOf(c.id).length;
  const asAuthor = api.viewerIsAuthor && !c.author.isGistAuthor;
  const hearted = asAuthor ? c.authorLiked : c.liked;
  const asking = api.delAsk === c.id;
  return (
    <div className="cl-acts">
      <button type="button" className={`cl-act${hearted ? " liked" : ""}`} onClick={() => api.like(c.id)} aria-label={hearted ? "Remove reaction" : "React"} aria-pressed={hearted}>
        <HeartI />
        {c.likes ? c.likes : null}
      </button>
      {!c.pending ? (
        <button type="button" className="cl-act rp" onClick={() => {
            api.startReply(c.id);
            // a reply at the last inline step would vanish behind "Continue thread", so open that thread instead
            if (drillOnReply) api.continueThread(c.id);
          }}>
          Respond o
        </button>
      ) : null}
      {api.canPin(c) ? (
        <button type="button" className={`cl-act pin${c.pinned ? " on" : ""}`} onClick={() => api.pin(c.id)} title={c.pinned ? "Unpin" : "Pin"}>
          <PinI />
          <span style={{ fontSize: 10.5 }}>{c.pinned ? "unpin" : "pin"}</span>
        </button>
      ) : null}
      {api.canDelete(c) ? (
        <button type="button" className={`cl-act del${asking ? " ask" : ""}`} onClick={() => api.remove(c.id)} aria-label="Delete comment">
          {asking ? (under > 0 ? `Tap again · deletes ${under} ${under === 1 ? "reply" : "replies"} too` : "Tap again to delete") : <BinI />}
        </button>
      ) : null}
    </div>
  );
}

/** At most ONE badge next to a name: "Author" (posted the gist/spot) wins over "OP" (started this thread). */
function Badges({ c, op = false }: { c: LifeComment; op?: boolean }) {
  if (c.author.isGistAuthor) return <span className="cl-badge op">Author</span>;
  if (op) return <span className="cl-badge op">OP</span>;
  return null;
}

function Header({ c }: { c: LifeComment }) {
  const a = c.author;
  return (
    <div className="cl-who">
      <NameLink author={a}>
        <Avatar author={a} />
        <div style={{ minWidth: 0 }}>
          <div className="cl-nm">
            {a.handle}
            <Badges c={c} />
          </div>
          {a.campus || a.major ? (
            <div className="cl-hdl">
              {a.campus ? <span className="cl-tag c">{a.campus}</span> : null}
              {a.major ? <span className="cl-tag m">{a.major}</span> : null}
            </div>
          ) : null}
        </div>
      </NameLink>
      <span className="cl-tm">{c.pending ? "sending…" : c.time}</span>
    </div>
  );
}

/* ---------- small overlapping faces: who is in this thread ---------- */

function FaceStack({ people }: { people: LifeAuthor[] }) {
  if (!people.length) return null;
  return (
    <span className="cl-faces" aria-hidden>
      {people.map((p) => (
        <span key={p.handle} className="f" style={{ background: avatarColour(p.handle) }}>
          {p.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.imageUrl} alt="" className="cl-avimg" draggable={false} />
          ) : (
            p.handle[0]?.toUpperCase()
          )}
        </span>
      ))}
    </span>
  );
}

function people(list: LifeComment[], max = 3): LifeAuthor[] {
  const seen = new Set<string>();
  const out: LifeAuthor[] = [];
  for (const c of list) {
    if (seen.has(c.author.handle)) continue;
    seen.add(c.author.handle);
    out.push(c.author);
    if (out.length >= max) break;
  }
  return out;
}

/* ---------- a reply inside a thread ---------- */

interface Tree {
  /** avitag of whoever a comment is answering */
  parentHandle: (c: LifeComment) => string | null;
  /** who started the thread (gets an "OP" tag when they reply in it) */
  opHandle: string;
  /** the reply with the most hearts (3+), if any */
  bestId: string | null;
  children: Map<string, LifeComment[]>;
  folded: Set<string>;
  toggleFold: (id: string) => void;
}

function under(tree: Tree, id: string): LifeComment[] {
  const out: LifeComment[] = [];
  for (const k of tree.children.get(id) ?? []) out.push(k, ...under(tree, k.id));
  return out;
}

function ReplyRow({ c, api, more, index, level, tree }: { c: LifeComment; api: LifeApi; more: boolean; index: number; level: 1 | 2; tree: Tree }) {
  const fresh = /^n\d+$/.test(c.id);
  const delay = fresh ? 0 : Math.min(index * 0.09, 0.55);
  const style: CSSProperties = { animationDelay: `${delay}s` };
  const bare = isBare(c);
  const kids = tree.children.get(c.id) ?? [];
  const answering = tree.parentHandle(c);
  const to = answering ? (
    <div className="cl-to">
      <span aria-hidden>↪</span> {answering}
    </div>
  ) : null;
  const below = kids.length ? under(tree, c.id) : [];
  const total = below.length;
  const atLimit = level === 2 && total > 0;
  const folded = level === 1 && tree.folded.has(c.id);
  const showKids = level === 1 && kids.length > 0 && !folded;
  const plural = (n: number) => `${n} ${n === 1 ? "reply" : "replies"}`;
  return (
    <li className={`cl-vr cl-cm cl-in${c.pinned ? " pinned" : ""}${api.liveIds?.[c.id] ? " cl-flash" : ""}`} data-cid={c.id} style={{ ...style, marginLeft: 0 }}>
      <div className="cl-gut">
        <i className="cl-elb" style={style} />
        {more ? <i className="cl-tr" style={style} /> : null}
      </div>
      <div className="cl-vav">
        <span className="cl-rip" style={{ animationDelay: `${delay + 0.25}s` }} aria-hidden />
        <Avatar author={c.author} style={{ animationDelay: `${delay + 0.2}s` }} />
        {showKids ? <i className="cl-atr" style={{ animationDelay: `${delay + 0.35}s` }} aria-hidden /> : null}
      </div>
      <div className="cl-vb" style={{ position: "relative" }}>
        {c.id === tree.bestId ? <div className="cl-ribbon">🔥 Top reply</div> : null}
        {bare ? (
          <div className="cl-bare" style={{ paddingTop: 0 }}>
            <div className="cl-nm" style={{ fontSize: 12.5 }}>
              {c.author.handle}
              <Badges c={c} op={c.author.handle === tree.opHandle} />
              {c.author.campus ? <span className="cl-tag c">{c.author.campus}</span> : null}
            </div>
            {to}
            <Body c={c} api={api} />
            <Actions c={c} api={api} drillOnReply={level === 2} />
            {c.authorLiked ? <Stamp api={api} /> : null}
          </div>
        ) : (
          <>
            <div className={`cl-vc${c.mine ? " mine" : ""}`}>
              <div className="cl-who">
                <div className="cl-nm">
                  {c.author.handle}
                  <Badges c={c} op={c.author.handle === tree.opHandle} />
                  {c.author.campus ? <span className="cl-tag c">{c.author.campus}</span> : null}
                </div>
                <span className="cl-tm">{c.pending ? "sending…" : c.time}</span>
              </div>
              {to}
              <Body c={c} api={api} />
            </div>
            <Actions c={c} api={api} drillOnReply={level === 2} />
            {c.authorLiked ? <Stamp api={api} /> : null}
          </>
        )}

        {showKids ? (
          <>
            <ul className="cl-vine cl-sub">
              {kids.map((k, i) => (
                <ReplyRow key={k.id} c={k} api={api} more={i < kids.length - 1} index={i} level={2} tree={tree} />
              ))}
            </ul>
            <button type="button" className="cl-pill hide cl-subpill" onClick={() => tree.toggleFold(c.id)}>
              Hide replies
            </button>
          </>
        ) : null}
        {folded ? (
          <button type="button" className="cl-pill cl-subpill" onClick={() => tree.toggleFold(c.id)}>
            <FaceStack people={people(below)} />
            {plural(total)}
          </button>
        ) : null}
        {atLimit ? (
          <button type="button" className="cl-pill solid cl-subpill" onClick={() => api.continueThread(c.id)}>
            Continue thread · {total} <span aria-hidden>→</span>
          </button>
        ) : null}
      </div>
    </li>
  );
}

/* ---------- a top-level comment (+ its replies) ---------- */

export function CommentItem({ c, api }: { c: LifeComment; api: LifeApi }) {
  const isOpen = api.open.has(c.id);
  const replies = isOpen ? api.repliesOf(c.id) : [];
  const state = api.threadState(c.id);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const best = replies.reduce<LifeComment | null>((b, r) => (r.likes >= 3 && (!b || r.likes > b.likes) ? r : b), null);
  const handleById = new Map<string, string>([[c.id, c.author.handle], ...replies.map((r): [string, string] => [r.id, r.author.handle])]);
  const tree: Tree = {
    parentHandle: (x) => (x.parentId ? (handleById.get(x.parentId) ?? null) : null),
    opHandle: c.author.handle,
    bestId: best?.id ?? null,
    children: (() => {
      const m = new Map<string, LifeComment[]>();
      for (const r of replies) m.set(r.parentId ?? "", [...(m.get(r.parentId ?? "") ?? []), r]);
      return m;
    })(),
    folded,
    toggleFold: (id) =>
      setFolded((f) => {
        const n = new Set(f);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
  };
  const level1 = tree.children.get(c.id) ?? [];
  const bare = isBare(c);
  const cls = `cl-cm cl-in${c.pinned ? " pinned" : ""}${api.flashId === c.id || api.liveIds?.[c.id] ? " cl-flash" : ""}`;
  return (
    <li className={cls} data-cid={c.id}>
      {bare ? (
        <div className="cl-bare">
          <Header c={c} />
          <Body c={c} api={api} />
          <Actions c={c} api={api} />
          {c.authorLiked ? <Stamp api={api} /> : null}
        </div>
      ) : (
        <>
          <svg className="cl-tail" viewBox="0 0 12 16" fill="currentColor" aria-hidden>
            <path d="M12 0H0L12 16V0Z" />
          </svg>
          <div className={`cl-bub${c.mine ? " mine" : ""}`}>
            <Header c={c} />
            <Body c={c} api={api} />
            <Actions c={c} api={api} />
            {c.authorLiked ? <Stamp api={api} /> : null}
          </div>
        </>
      )}
      {c.replyCount > 0 ? (
        <div className="cl-thread" style={{ "--cl-vc": threadColor(c.rootId) } as CSSProperties}>
          {isOpen ? (
            <>
              {state === "loading" && replies.length === 0 ? <div className="cl-pill hide">Loading replies…</div> : null}
              {state === "error" ? (
                <button type="button" className="cl-pill" onClick={() => api.retryThread(c.id)}>
                  Couldn&apos;t load replies. Tap to retry
                </button>
              ) : null}
              {replies.length > 0 ? (
                <ul className="cl-vine">
                  {level1.map((r, i) => (
                    <ReplyRow key={r.id} c={r} api={api} more={i < level1.length - 1} index={i} level={1} tree={tree} />
                  ))}
                </ul>
              ) : null}
              <button type="button" className="cl-pill hide" onClick={() => api.toggleThread(c.id, false)}>
                Hide replies
              </button>
            </>
          ) : (
            <button type="button" className="cl-pill" onClick={() => api.toggleThread(c.id, true)}>
              <FaceStack people={people(api.repliesOf(c.id))} />
              {c.replyCount} {c.replyCount === 1 ? "reply" : "replies"}
            </button>
          )}
        </div>
      ) : null}
    </li>
  );
}
