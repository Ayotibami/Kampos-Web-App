"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Image from "next/image";
import {
  ArrowLeft,
  CheckCheck,
  Sparkles,
  Moon,
  MessageCircle,
  Flame,
  Heart,
  Video,
  SettingsIconFill,
  RepostIconFill,
  BroadcastsIconFill,
  AllGistsIconFill,
  TrendingIconFill,
  ChevronRight,
  X,
  RefreshCw,
} from "@/components/ui/icons";
import { useNotificationStore, type Notification, type NotificationCategory, type DigestItem, type TargetType } from "@/stores/notificationStore";
import { useLayoutStore } from "@/stores/layoutStore";
import { api } from "@/lib/api";
import { Modal } from "@/components/ui/Modal";
import { PushOptInBanner } from "@/components/notifications/PushOptInBanner";
import KappyWaving from "@/assets/illustrations/KappyWaving.webp";
import KappyAvatar from "@/assets/illustrations/kappyhead.png";

// Same ssr:false/lazy-chunk reasoning FeedContent.tsx's own copy of this
// import already uses — pure interactive chrome, nothing a crawler needs
// from this page's server-rendered HTML, and no reason to pull Hot's own
// composer bundle into this page's initial load when most visits here
// never touch a birthday notification at all.
const EDeyHotComposer = dynamic(
  () => import("@/components/gist/EDeyHotComposer").then((m) => m.EDeyHotComposer),
  { ssr: false },
);

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  COMMENT: "Comments",
  REPOST: "Reposts",
  HOT_EXPIRING: "Hot posts about to disappear",
  DIGEST: "Catch Up",
  INACTIVITY_NUDGE: "\"Come back\" reminders",
  ACTIVATION_NUDGE: "\"Post something\" reminders",
  ANNOUNCEMENT: "Announcements",
  CAMPUSMATE_GIST: "Gist",
  BIRTHDAY: "Baiday Wishes",
  BIRTHDAY_ANNOUNCEMENT: "Other students' birthdays",
  BIRTHDAY_POST: "Birthday posts",
};

// Every category a user can actually toggle in Notification settings —
// deliberately NOT all of NotificationCategory: ANNOUNCEMENT (a king
// broadcast) is excluded on purpose, so it never shows up as a mutable
// row at all. See PreferencesPanel below.
// BIRTHDAY (your own happy-birthday wish) is deliberately left out, same as
// ANNOUNCEMENT — setting a birthday in the first place already IS the
// opt-in (see ProfileSettingsForm's Baiday Wishes copy), and un-setting it
// is the opt-out; a separate mute toggle for it would just be confusing.
// BIRTHDAY_ANNOUNCEMENT (seeing OTHER students' birthdays) is an ordinary
// ambient-content preference, same as CAMPUSMATE_GIST, so it stays mutable.
// BIRTHDAY_POST (the circle seeing the celebrant's OWN birthday post) is
// the same shape again — about someone else, not the recipient — so it's
// mutable too.
const MUTABLE_CATEGORIES: NotificationCategory[] = [
  "COMMENT",
  "REPOST",
  "HOT_EXPIRING",
  "DIGEST",
  "CAMPUSMATE_GIST",
  "BIRTHDAY_ANNOUNCEMENT",
  "BIRTHDAY_POST",
  "INACTIVITY_NUDGE",
  "ACTIVATION_NUDGE",
];

// "Every Bubble": every notification is Kappy's own speech bubble (his
// face sits in the corner of each one, constant). What shows INSIDE is
// purely data-driven, not category-gated — whenever the backend actually
// resolved a real actor photo (actor_avitag + actor_image_url) it shows
// as a chip, whenever it resolved real content media (image_kind ===
// 'MEDIA' + image_url) it shows as a thumbnail underneath, and either,
// both or neither can be true at once (a comment shows the commenter's
// face AND the gist's own picture; your own gist hitting a milestone
// shows only its picture; a nudge shows neither). See hasActor/hasMedia
// in NotificationRow below for the actual checks.
const CATEGORY_META: Record<
  NotificationCategory,
  { label: string; labelClass: string; tintVar: string; icon: typeof MessageCircle; iconBgClass: string }
> = {
  COMMENT: { label: "Comment", labelClass: "text-brand", tintVar: "var(--color-brand)", icon: MessageCircle, iconBgClass: "bg-brand" },
  REPOST: { label: "Repost", labelClass: "text-brand-dark", tintVar: "var(--color-brand-dark)", icon: RepostIconFill, iconBgClass: "bg-brand-dark" },
  HOT_EXPIRING: { label: "Hot expiring", labelClass: "", tintVar: "var(--hot-a)", icon: Flame, iconBgClass: "" },
  DIGEST: { label: "Catch Up", labelClass: "text-brand-accent", tintVar: "var(--color-brand-accent)", icon: Sparkles, iconBgClass: "bg-brand-accent" },
  INACTIVITY_NUDGE: { label: "Nudge", labelClass: "text-faint", tintVar: "var(--color-faint)", icon: Moon, iconBgClass: "bg-faint" },
  ACTIVATION_NUDGE: { label: "Nudge", labelClass: "text-faint", tintVar: "var(--color-faint)", icon: BroadcastsIconFill, iconBgClass: "bg-faint" },
  // Full-strength brand, not the faint gray the nudges use — this is an
  // official message from Kampos itself, not a background system ping,
  // and should read with that weight.
  ANNOUNCEMENT: { label: "Announcement", labelClass: "text-brand", tintVar: "var(--color-brand)", icon: BroadcastsIconFill, iconBgClass: "bg-brand" },
  CAMPUSMATE_GIST: { label: "Gist", labelClass: "text-brand", tintVar: "var(--color-brand)", icon: AllGistsIconFill, iconBgClass: "bg-brand" },
  // Warm gold instead of brand blue — the one pair of categories that gets
  // to read as a genuine celebration rather than routine app activity.
  BIRTHDAY: { label: "Baiday", labelClass: "text-warning", tintVar: "var(--color-warning)", icon: Heart, iconBgClass: "bg-warning" },
  BIRTHDAY_ANNOUNCEMENT: { label: "Baiday", labelClass: "text-warning", tintVar: "var(--color-warning)", icon: BroadcastsIconFill, iconBgClass: "bg-warning" },
  // Flame instead of the broadcast/heart the other two baiday categories
  // use — this one's specifically "they posted on Hot," so it gets Hot's
  // own icon language, still in the warm gold the whole baiday family
  // shares.
  BIRTHDAY_POST: { label: "Baiday", labelClass: "text-warning", tintVar: "var(--color-warning)", icon: Flame, iconBgClass: "bg-warning" },
};

// HOT_EXPIRING reuses "as e dey hot"'s own flame gradient tokens (globals.css)
// rather than a flat brand color — it's the one feature on the app that
// already gets to read as "fire", and this is literally a post expiring.
const HOT_GRADIENT = { background: "linear-gradient(180deg, var(--hot-a), var(--hot-b))" };

// Same data-driven actor+media split as CATEGORY_META above, one level
// down — each bundled Catch Up item can carry both an actor chip and a
// media thumbnail too (REACTION_MILESTONE never has an actor — it's your
// own content, no second party). The icon+tint stays as the fallback
// look for whichever slot(s) the backend didn't resolve a real picture
// for (image_kind/actor_image_url came back empty).
const DIGEST_ITEM_META: Record<string, { label: (actor: string | null) => string; icon: typeof MessageCircle; solid: string; tint: string }> = {
  // Key stays the OLD name on purpose — this renders historical digest
  // bundles whose stored payload JSON literally has "COURSEMATE_GIST"
  // baked in from before the category was renamed to CAMPUSMATE_GIST and
  // moved off the digest batch entirely (see notification.service.ts).
  // Nothing new ever lands here anymore; a fresh campusmate gist shows as
  // its own instant notification via CATEGORY_META above instead.
  COURSEMATE_GIST: {
    label: (a) => (a ? `${a} posted a gist` : "A campusmate posted a gist"),
    icon: AllGistsIconFill,
    solid: "var(--color-brand)",
    tint: "color-mix(in srgb, var(--color-brand) 14%, transparent)",
  },
  REACTION_MILESTONE: {
    label: () => "Your gist hit a milestone",
    icon: Heart,
    solid: "var(--color-warning)",
    tint: "color-mix(in srgb, var(--color-warning) 18%, transparent)",
  },
  TRENDING_GIST: {
    label: (a) => (a ? `${a}'s gist is trending` : "A gist is trending"),
    icon: TrendingIconFill,
    solid: "var(--color-success)",
    tint: "color-mix(in srgb, var(--color-success) 16%, transparent)",
  },
  TRENDING_AMEBO: {
    label: (a) => (a ? `${a}'s gist is trending` : "A gist is trending"),
    icon: TrendingIconFill,
    solid: "var(--color-success)",
    tint: "color-mix(in srgb, var(--color-success) 16%, transparent)",
  },
  SPOT_LIKES: {
    label: (a) => (a ? `${a}'s Spot is blowing up` : "A Spot video is blowing up"),
    icon: Video,
    solid: "var(--color-brand-accent)",
    tint: "color-mix(in srgb, var(--color-brand-accent) 16%, transparent)",
  },
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

// Today / Yesterday / This week / Earlier — Signal Cards groups by
// recency instead of a flat list, so a long-unread inbox still reads as
// "this just happened" vs "catching up on older stuff". "Earlier" only
// ever spans up to ~3 weeks since cleanupOld() (backend) clears anything
// past 30 days. Notifications arrive newest-first from the store, so the
// split preserves order within each bucket.
const DAY_MS = 24 * 60 * 60 * 1000;
const GROUP_ORDER = ["Today", "Yesterday", "This week", "Earlier"] as const;

function groupByDay(notifications: Notification[]): { label: string; items: Notification[] }[] {
  const buckets: Record<(typeof GROUP_ORDER)[number], Notification[]> = {
    Today: [],
    Yesterday: [],
    "This week": [],
    Earlier: [],
  };
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  for (const n of notifications) {
    const createdMidnight = new Date(n.created_at);
    createdMidnight.setHours(0, 0, 0, 0);
    const dayDiff = Math.round((startOfToday.getTime() - createdMidnight.getTime()) / DAY_MS);

    if (dayDiff <= 0) buckets.Today.push(n);
    else if (dayDiff === 1) buckets.Yesterday.push(n);
    else if (dayDiff <= 7) buckets["This week"].push(n);
    else buckets.Earlier.push(n);
  }

  return GROUP_ORDER.filter((label) => buckets[label].length > 0).map((label) => ({ label, items: buckets[label] }));
}

// COMPOSE and HOT_POST are both absent from this switch — neither resolves
// from targetId alone. COMPOSE has no target at all (it's just "go open
// the composer"); HOT_POST needs the POSTER's avitag, not the post id, to
// build its URL. Both are handled in resolveNotificationTarget below,
// which has what this targetId-only helper doesn't.
function hrefForTarget(targetType: TargetType | null, targetId: string | null): string | null {
  if (!targetType || !targetId) return null;
  switch (targetType) {
    case "GIST":
      return `/gist/${targetId}`;
    case "SPOT":
      // There's no /spot/[id] route — Spot is a single swipeable feed
      // (app/spot/page.tsx) that opens a specific clip via a `spot` query
      // param (see VideoFeedContent.tsx's own deepLinkSpotId read).
      // Confirmed live: the path-segment form 404s outright.
      return `/spot?spot=${targetId}`;
    case "PROFILE":
      return `/${targetId}`;
    default:
      return null;
  }
}

/** Resolves a notification (or a bundled digest item) to wherever tapping
 * it should actually go — a real route every time now: COMPOSE opens
 * /compose (its own standalone Create Gist sheet) and HOT_POST opens
 * /hot?avitag=<poster> (its own standalone Hot viewer) — both used to be
 * special client-side actions reaching into a different page's local
 * state, back when neither had an address of its own. Centralized here so
 * NotificationRow and DigestSubitem can't drift apart on this logic. */
function resolveNotificationTarget(
  targetType: TargetType | null,
  targetId: string | null,
  actorAvitag: string | null,
  category?: NotificationCategory,
): { kind: "route"; href: string } | null {
  if (targetType === "COMPOSE") return { kind: "route", href: "/compose" };
  // Mirrors the backend's buildPushUrl exactly (notification.service.ts) —
  // both birthday categories now link into Hot's composer rather than a
  // plain profile visit, neither pre-filling real post text (a placeholder
  // only — nothing should put words in anyone's mouth about what they
  // actually post). Kept in sync by hand, same as everything else on this
  // function's own doc comment.
  // Both birthday categories still have ONE real HOT_POST target each
  // though: notifyBirthdayPostedYou (notification.service.ts) reuses the
  // plain BIRTHDAY category for "so-and-so posted you" (direct/personal,
  // about the celebrant, same reasoning as their own wish notification),
  // so BIRTHDAY alone isn't "go open the composer" — only BIRTHDAY with no
  // real target (the self-wish/announcement, both target_type PROFILE) is.
  // Falling through to the ordinary HOT_POST branch below for the posted-
  // you case opens the actual post, not another empty composer.
  if (category === "BIRTHDAY_ANNOUNCEMENT" && actorAvitag && targetType !== "HOT_POST") {
    // wishFor tags whatever gets posted with who it's for (kept in sync
    // with the backend's buildPushUrl by hand, same as everything else on
    // this function's own doc comment) — see hot_posts.birthday_wish_for.
    return {
      kind: "route",
      href: `/hot?compose=1&placeholder=${encodeURIComponent(`Wish ${actorAvitag} an happy birthday !`)}&wishFor=${encodeURIComponent(actorAvitag)}`,
    };
  }
  if (category === "BIRTHDAY" && targetType !== "HOT_POST") {
    return {
      kind: "route",
      href: `/hot?compose=1&placeholder=${encodeURIComponent("🎂 Oya, na you dey hot today , post yourself")}`,
    };
  }
  // The post's own id rides along as `post` so the viewer opens straight
  // to THAT post instead of wherever it'd otherwise land (that person's
  // own first-unseen post — see EDeyHotViewer's resumeIndex) — every
  // HOT_POST-targeted notification today always carries a real targetId,
  // but an actor with no targetId still gets a working (if unspecific)
  // link rather than none at all. Kept in sync with the backend's
  // buildPushUrl by hand, same as everything else on this function's own
  // doc comment.
  if (targetType === "HOT_POST" && actorAvitag) {
    const base = `/hot?avitag=${encodeURIComponent(actorAvitag)}`;
    return { kind: "route", href: targetId ? `${base}&post=${encodeURIComponent(targetId)}` : base };
  }
  const href = hrefForTarget(targetType, targetId);
  return href ? { kind: "route", href } : null;
}

type ResolvedTarget = ReturnType<typeof resolveNotificationTarget>;

function DigestSubitem({ item, onNavigate }: { item: DigestItem; onNavigate: (target: ResolvedTarget) => void }) {
  // Hooks run before the meta-missing early return below, per rules of
  // hooks. Same broken-load-degrades-gracefully reasoning as
  // NotificationRow's own actorFailed/mediaFailed.
  const [actorFailed, setActorFailed] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const meta = DIGEST_ITEM_META[item.trigger_type];
  // None of the digest-eligible trigger types ever carry HOT_POST/COMPOSE
  // (those are instant/periodic-only), so this always resolves to a plain
  // route or null in practice — routed through the same resolver anyway
  // so the two components can't quietly drift apart on this logic.
  const target = resolveNotificationTarget(item.target_type, item.target_id, item.actor_avitag);
  if (!meta) return null;
  const Icon = meta.icon;
  // Purely data-driven, independent checks — only trust what the backend
  // actually resolved, never assume one implies the other. A campusmate
  // item can carry both; a milestone item (no second party) only ever
  // has hasMedia true.
  const hasActor = !!item.actor_avitag && !!item.actor_image_url && !actorFailed;
  const hasMedia = item.image_kind === "MEDIA" && !!item.image_url && !mediaFailed;

  return (
    <button
      type="button"
      disabled={!target}
      onClick={(e) => {
        e.stopPropagation();
        if (target) onNavigate(target);
      }}
      className="relative z-10 flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition enabled:hover:bg-surface enabled:active:scale-[0.98] disabled:opacity-60"
    >
      {hasActor || hasMedia ? (
        <span className="relative h-8 w-8 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={(hasActor ? item.actor_image_url : item.image_url)!}
            alt=""
            onError={() => (hasActor ? setActorFailed(true) : setMediaFailed(true))}
            className={`h-8 w-8 object-cover ${hasActor ? "rounded-full" : "rounded-lg"}`}
          />
          {/* Both at once: the actor's face as the primary circle, the
              content's own media as a small corner chip overlapping it —
              same corner-badge language the top-level bubble's Hot flame
              badge already uses. */}
          {hasActor && hasMedia && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.image_url!}
              alt=""
              onError={() => setMediaFailed(true)}
              className="absolute -bottom-1 -right-1 h-4 w-4 rounded-[5px] border border-surface object-cover"
            />
          )}
        </span>
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: meta.tint, color: meta.solid }}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      )}
      <span className="min-w-0 flex-1 truncate font-nunito text-[12px] font-bold text-ink">{meta.label(item.actor_avitag)}</span>
      {target && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-faint" />}
    </button>
  );
}

function DigestExpandPanel({ items, onNavigate }: { items: DigestItem[]; onNavigate: (target: ResolvedTarget) => void }) {
  return (
    <div className="mt-2 flex flex-col gap-0.5 rounded-2xl bg-surface-2 p-2">
      {items.map((item, i) => (
        <DigestSubitem key={i} item={item} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

// Sticker Wall: each notification is a little scrapbook sticker sitting
// on the doodle wall, slightly tilted (alternating, derived from the
// notification's own id so it stays stable across re-renders). Kappy's
// face pokes up off the top edge with a small tail pointing into the
// card — he's always the one speaking. Order: who + when (one line) →
// what he's saying → what it looked like (media, only when real — see
// hasActor/hasMedia, never a category default). Unread cards get a soft
// ring in the category's own color; read ones stay plain.
function NotificationRow({
  notification,
  onOpenHotComposer,
}: {
  notification: Notification;
  /** Birthday categories open the Hot composer as a real overlay on THIS
   * page instead of navigating to /hot at all — see the doc comment on
   * handleRowClick's own BIRTHDAY branch below for why that distinction
   * matters (closing a modal should never leave you somewhere else than
   * where you tapped it from). */
  onOpenHotComposer: (prefillText?: string, placeholder?: string, wishFor?: string) => void;
}) {
  const router = useRouter();
  const markRead = useNotificationStore((s) => s.markRead);
  const [expanded, setExpanded] = useState(false);
  // A resolved URL can still fail to actually load (a Cloudinary link
  // that 403s, a since-deleted asset) — tracked per-image so a broken
  // load degrades to "nothing shown" (same as never having resolved one)
  // instead of a visible broken-image icon on the sticker.
  const [actorFailed, setActorFailed] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const unread = !notification.read_at;
  const meta = CATEGORY_META[notification.category];
  const isDigest = notification.category === "DIGEST";
  const items = notification.payload?.items ?? [];
  const isHot = notification.category === "HOT_EXPIRING";
  const hasActor = !!notification.actor_avitag && !!notification.actor_image_url && !actorFailed;
  const hasMedia = notification.image_kind === "MEDIA" && !!notification.image_url && !mediaFailed;
  // Stable per-card tilt (not random on every render) — derived from the
  // id's own last character so it never jitters on re-render or refetch.
  const tilt = notification.notification_id.charCodeAt(notification.notification_id.length - 1) % 2 === 0 ? "-1deg" : "1.1deg";
  const catColor = isHot ? "var(--hot-a)" : meta.tintVar;

  // One shared landing spot for every "actually go somewhere" tap — a
  // bundled digest item (via DigestExpandPanel's onNavigate) and this
  // row's own top-level target both end up here. Every resolved target is
  // a real route now (COMPOSE -> /compose, HOT_POST -> /hot?avitag=...,
  // see resolveNotificationTarget), and neither of those pages has any
  // stored "already consumed" state to dedupe against — both just derive
  // what to show fresh from the URL on every mount — so this needs no
  // cache-busting trick for repeat taps the way the old Feed-embedded
  // versions of both did.
  const performTarget = (target: ResolvedTarget) => {
    if (!target) return;
    markRead(notification.notification_id);
    router.push(target.href);
  };

  const topTarget = resolveNotificationTarget(notification.target_type, notification.target_id, notification.actor_avitag, notification.category);

  const handleRowClick = () => {
    if (isDigest) {
      markRead(notification.notification_id);
      setExpanded((v) => !v);
    } else if (
      (notification.category === "BIRTHDAY" || notification.category === "BIRTHDAY_ANNOUNCEMENT") &&
      notification.target_type !== "HOT_POST"
    ) {
      // Opens the composer AS A MODAL right here on Notifications, never
      // navigating to /hot at all — unlike every other target (a real
      // route, since there's always somewhere sensible to land once
      // whatever you tapped into is dismissed), a tap here is "go do a
      // quick thing," not "go look at a thing." Routing there and back
      // means closing the composer leaves you on the Hot page instead of
      // back where you actually tapped from — this skips that entirely.
      // Mirrors buildPushUrl/resolveNotificationTarget's own copy exactly
      // (kept in sync by hand, same convention those two already follow)
      // — the push notification's own tap still has to navigate (no
      // "current page" to overlay when the app wasn't even open), this is
      // only for taps that happen with the app already sitting right here.
      // Excluded here: notifyBirthdayPostedYou also fires under the plain
      // BIRTHDAY category but carries a real HOT_POST target — that one's
      // "go look at a thing," not "go do a quick thing," so it falls
      // through to the normal performTarget(topTarget) branch below
      // instead, same as every other HOT_POST notification.
      markRead(notification.notification_id);
      if (notification.category === "BIRTHDAY_ANNOUNCEMENT" && notification.actor_avitag) {
        onOpenHotComposer(undefined, `Wish ${notification.actor_avitag} an happy birthday !`, notification.actor_avitag);
      } else {
        onOpenHotComposer(undefined, "🎂 Oya, na you dey hot today , post yourself");
      }
    } else {
      performTarget(topTarget);
    }
  };

  return (
    <div className="flex items-start gap-2">
      {/* Kappy's own constant face — sits OUTSIDE the card now, beside it
          at the top, upright (never tilted with the card). The classic
          chat-bubble "sender avatar beside the message" pattern, paired
          with the card's own tail pointing back at him below. */}
      <span className="relative z-10 mt-1 h-9 w-9 shrink-0 overflow-hidden rounded-full border-[3px] bg-white shadow-md" style={{ borderColor: catColor }}>
        <Image src={KappyAvatar} alt="" width={36} height={36} className="h-full w-full object-cover" />
      </span>

      <div className="relative min-w-0 flex-1" style={{ transform: `rotate(${tilt})` }}>
        {/* Tail pointing left, back at Kappy — the card is clearly his,
            without needing to sit on top of or beside his own circle. */}
        <span
          className="absolute -left-[7px] top-4 z-10 h-0 w-0 border-y-[6px] border-r-[8px] border-y-transparent"
          style={{ borderRightColor: catColor }}
          aria-hidden
        />
        <div
          className="rounded-[20px] bg-surface-2 p-2.5 shadow-[0_6px_16px_-6px_rgba(23,26,31,0.18)]"
          style={unread ? { boxShadow: `0 6px 16px -6px rgba(23,26,31,0.18), 0 0 0 2px color-mix(in srgb, ${catColor} 45%, transparent)` } : undefined}
        >
        <button type="button" onClick={handleRowClick} className="w-full text-left">
          {/* Who + when together — the two pieces of metadata about the
              event belong on one line, same as any social app's
              "name · time" convention. Category pill stays pinned right. */}
          <div className="mb-1.5 flex items-center gap-1.5">
            {hasActor && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={notification.actor_image_url!}
                  alt=""
                  onError={() => setActorFailed(true)}
                  className="h-7 w-7 shrink-0 rounded-full border-2 object-cover"
                  style={{ borderColor: catColor }}
                />
                <span className="font-nunito text-[11.5px] font-extrabold text-ink">{notification.actor_avitag}</span>
                <span className="h-[2.5px] w-[2.5px] shrink-0 rounded-full bg-faint" aria-hidden />
              </>
            )}
            <span className="shrink-0 font-nunito text-[10px] font-semibold text-faint">{timeAgo(notification.created_at)}</span>
            <span
              className="ml-auto shrink-0 rounded-full px-2 py-0.5 font-nunito text-[9px] font-extrabold uppercase tracking-wide text-white"
              style={isHot ? HOT_GRADIENT : { background: catColor }}
            >
              {meta.label}
            </span>
          </div>

          {/* What Kappy's saying — reads before the media now, since text
              gives context instantly (and renders before any image has
              even loaded) while a bare photo first doesn't say why it's
              there. Unread is already carried by the card's own colored
              ring, so there's no separate dot duplicating that signal. */}
          <div className="mb-1.5 flex items-start justify-between gap-2">
            <p className={`flex-1 font-nunito text-[13px] font-bold leading-snug ${unread ? "text-ink" : "text-muted"}`}>{notification.kappy_line}</p>
            <div className="mt-0.5 flex shrink-0 items-center gap-1.5">
              {isDigest && items.length > 0 && (
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-faint transition-transform ${expanded ? "rotate-90" : ""}`} />
              )}
            </div>
          </div>

          {/* What it looked like — media, only when real. No frame — just
              the picture itself, rounded, so it doesn't eat height. */}
          {hasMedia && (
            <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={notification.image_url!}
                alt=""
                onError={() => setMediaFailed(true)}
                className="h-full w-full object-cover"
              />
              {isHot && (
                <span
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-surface"
                  style={HOT_GRADIENT}
                  aria-hidden
                >
                  <Flame className="h-2.5 w-2.5 text-white" />
                </span>
              )}
            </div>
          )}
        </button>

        {isDigest && expanded && items.length > 0 && <DigestExpandPanel items={items} onNavigate={performTarget} />}
        </div>
      </div>
    </div>
  );
}

// One short line per category so each switch reads as a decision, not
// just a label — shown directly under the row's name in the modal.
const CATEGORY_DESCRIPTIONS: Record<NotificationCategory, string> = {
  COMMENT: "When someone comments on your gist or amebo",
  REPOST: "When someone reposts something of yours",
  HOT_EXPIRING: "When a hot post you're in is about to disappear",
  DIGEST: "A roundup of what you missed, every so often",
  INACTIVITY_NUDGE: "A nudge if you've been away for a while",
  ACTIVATION_NUDGE: "A nudge to post if your feed's gone quiet",
  // Not shown in settings at all (see MUTABLE_CATEGORIES) — kept here only
  // because CATEGORY_DESCRIPTIONS is typed to cover every category.
  ANNOUNCEMENT: "Official messages from Kampos — can't be turned off",
  CAMPUSMATE_GIST: "The moment someone from your school posts a gist",
  // Also not shown in settings — set via Baiday Wishes on Profile, not a
  // mute toggle (see MUTABLE_CATEGORIES' own doc comment).
  BIRTHDAY: "Kappy's own happy-birthday wish, on your day",
  BIRTHDAY_ANNOUNCEMENT: "When it's another student's birthday",
  BIRTHDAY_POST: "When a student you're close to posts on their birthday",
};

/** Same switch look as SoundToggle, local to this panel so each row can
 * carry its own per-category saving state. */
function PreferenceSwitch({
  on,
  disabled,
  label,
  onToggle,
}: {
  on: boolean;
  disabled: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${on ? "Turn off" : "Turn on"} ${label}`}
      disabled={disabled}
      onClick={onToggle}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        on ? "bg-brand" : "bg-line dark:bg-white/15"
      }`}
    >
      <span
        className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-[left] duration-200 ease-out ${
          on ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

function PreferenceRow({
  cat,
  enabled,
  saving,
  onToggle,
}: {
  cat: NotificationCategory;
  enabled: boolean;
  saving: boolean;
  onToggle: () => void;
}) {
  const meta = CATEGORY_META[cat];
  const Icon = meta.icon;
  const isHot = cat === "HOT_EXPIRING";
  return (
    <div className="flex items-center gap-3 py-3.5">
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${meta.iconBgClass}`}
        style={isHot ? HOT_GRADIENT : undefined}
      >
        <Icon className="h-4 w-4 text-white" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-nunito text-[13px] font-bold text-ink">{CATEGORY_LABELS[cat]}</p>
        <p className="mt-0.5 font-nunito text-[11.5px] leading-snug text-muted">{CATEGORY_DESCRIPTIONS[cat]}</p>
      </div>
      <PreferenceSwitch on={enabled} disabled={saving} label={CATEGORY_LABELS[cat]} onToggle={onToggle} />
    </div>
  );
}

function PreferencesPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [muted, setMuted] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [savingCat, setSavingCat] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      try {
        const res = await api.get<{ data: { muted_categories: string[] } }>("/notifications/preferences");
        setMuted(res.data.data.muted_categories);
      } catch {
        /* defaults to nothing muted */
      } finally {
        setLoaded(true);
      }
    })();
  }, [open]);

  const toggle = async (category: string) => {
    const next = muted.includes(category) ? muted.filter((c) => c !== category) : [...muted, category];
    setMuted(next);
    setSavingCat(category);
    try {
      await api.put("/notifications/preferences", { muted_categories: next });
    } finally {
      setSavingCat(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} variant="sheet" desktopCenter>
      <div className="max-h-[85vh] overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] md:rounded-3xl">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line md:hidden" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-nunito text-lg font-extrabold text-ink">Notification settings</h2>
            <p className="mt-0.5 font-nunito text-[12.5px] text-muted">Choose what Kappy should let you know about.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-line/60 active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!loaded ? (
          <div className="mt-4 flex flex-col gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-2xl bg-line/40" />
            ))}
          </div>
        ) : (
          <div className="mt-2 flex flex-col divide-y divide-line">
            {MUTABLE_CATEGORIES.map((cat) => (
              <PreferenceRow
                key={cat}
                cat={cat}
                enabled={!muted.includes(cat)}
                saving={savingCat === cat}
                onToggle={() => void toggle(cat)}
              />
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function NotificationsContent() {
  const router = useRouter();
  // Individual selectors, not one whole-store destructure — the store also
  // carries `unreadCount`, which bumps on every WS push (see
  // notificationStore.ts), and a whole-store subscribe here would re-render
  // this entire page on every one of those even though nothing it renders
  // reads that field. Each selector below only re-renders this component
  // when the specific field it names actually changes; fetchAll/markAllRead
  // are stable function references from the store body, same as any other
  // Zustand action.
  const notifications = useNotificationStore((s) => s.notifications);
  const loaded = useNotificationStore((s) => s.loaded);
  const error = useNotificationStore((s) => s.error);
  const fetchAll = useNotificationStore((s) => s.fetchAll);
  const markAllRead = useNotificationStore((s) => s.markAllRead);
  const [showPrefs, setShowPrefs] = useState(false);

  // Birthday notifications open Hot's composer right here as a modal
  // overlay (see NotificationRow's own handleRowClick doc comment) rather
  // than navigating to /hot — this page stays mounted underneath the whole
  // time, so closing the composer always puts you right back where you
  // tapped it from.
  const [hotComposerOpen, setHotComposerOpen] = useState(false);
  const [hotComposerPrefill, setHotComposerPrefill] = useState<string | undefined>(undefined);
  const [hotComposerPlaceholder, setHotComposerPlaceholder] = useState<string | undefined>(undefined);
  // The celebrant's avitag — set only for the BIRTHDAY_ANNOUNCEMENT ("wish
  // someone") flow, never the celebrant's own composer. Carried straight
  // through to the actual post-creation call (see EDeyHotComposer's own
  // birthdayWishFor prop) so the backend can tag the resulting post and
  // notify them — see notification.service.ts's notifyBirthdayPostedYou.
  const [hotComposerWishFor, setHotComposerWishFor] = useState<string | undefined>(undefined);
  const openHotComposer = useCallback((prefillText?: string, placeholder?: string, wishFor?: string) => {
    setHotComposerPrefill(prefillText);
    setHotComposerPlaceholder(placeholder);
    setHotComposerWishFor(wishFor);
    setHotComposerOpen(true);
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  // Drives MobileTabBar's own hide-on-scroll (mounted outside this
  // component, see layoutStore.ts's own doc comment) — this page's own
  // header stays static, but the bottom nav follows the same scroll
  // direction the feed and profile pages already use.
  const scrollListenerCleanupRef = useRef<(() => void) | null>(null);
  const setScrollRef = useCallback((node: HTMLDivElement | null) => {
    scrollListenerCleanupRef.current?.();
    scrollListenerCleanupRef.current = null;
    if (!node) return;

    // AppShell's "panel" variant only locks its own height + scrolls
    // internally at md: (desktop) and up — on mobile there's no such
    // constraint, so the page actually scrolls the window/body instead,
    // and `node.scrollTop` just stays 0 the whole time. Same dual-read
    // ProfileView's own header listener already needs for exactly this
    // reason: read whichever one is actually non-zero.
    const read = () => node.scrollTop || window.scrollY;
    let baseline = read();
    const onScroll = () => {
      const y = read();
      if (y <= 0) {
        useLayoutStore.getState().setMobileNavVisible(true);
        baseline = y;
        return;
      }
      const delta = y - baseline;
      if (delta <= -4) {
        useLayoutStore.getState().setMobileNavVisible(true);
        baseline = y;
      } else if (delta >= 4) {
        useLayoutStore.getState().setMobileNavVisible(false);
        baseline = y;
      }
    };

    node.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    scrollListenerCleanupRef.current = () => {
      node.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
      useLayoutStore.getState().setMobileNavVisible(true);
    };
  }, []);

  const hasUnread = notifications.some((n) => !n.read_at);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Same faint tiled doodle AppShell's own "panel" variant already
          paints behind this page — that copy is desktop-only (md:block),
          so on mobile this screen was missing it entirely. Painted here
          directly instead so it shows regardless of viewport. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0 opacity-50 dark:opacity-50 dark:invert"
        style={{
          backgroundImage: "url('/brand/doodles.svg')",
          backgroundRepeat: "repeat",
          backgroundSize: "220px auto",
        }}
      />

      <div className="relative z-10 flex items-center justify-between border-b border-line px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))]">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => router.back()} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full text-ink">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="font-nunito text-base font-extrabold text-ink">Notifications</h1>
        </div>
        <div className="flex items-center gap-1">
          {hasUnread && (
            <button
              type="button"
              onClick={markAllRead}
              aria-label="Mark all read"
              title="Mark all read"
              className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-brand-tint hover:text-brand active:scale-95"
            >
              <CheckCheck className="h-[18px] w-[18px]" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPrefs(true)}
            aria-label="Notification settings"
            title="Settings"
            className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-brand-tint hover:text-brand active:scale-95"
          >
            <SettingsIconFill className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      <PreferencesPanel open={showPrefs} onClose={() => setShowPrefs(false)} />

      <PushOptInBanner />

      <div className="relative z-10 border-b border-line px-4 py-2.5">
        <p className="font-nunito text-[11px] leading-snug text-faint">
          This na Kappy keeping you posted on updates, wetin you no suppose miss, and small reminders. After 30 days we
          clear old notifications so we go get more space for new ones.
        </p>
      </div>

      <div ref={setScrollRef} className="relative z-10 min-h-0 flex-1 overflow-y-auto px-2 pb-8 pt-3">
        {!loaded ? (
          <div className="flex flex-col gap-2.5 px-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-line/40" />
            ))}
          </div>
        ) : notifications.length > 0 ? (
          <div className="flex flex-col gap-4">
            {groupByDay(notifications).map((group) => (
              <div key={group.label} className="flex flex-col gap-2">
                <p className="px-1 font-nunito text-[11px] font-extrabold uppercase tracking-wide text-faint">{group.label}</p>
                <div className="flex flex-col gap-3">
                  {group.items.map((n) => (
                    <NotificationRow key={n.notification_id} notification={n} onOpenHotComposer={openHotComposer} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          // The fetch itself failed — genuinely different from "confirmed
          // zero notifications" below, and was previously indistinguishable
          // from it (a dead backend read exactly like an empty inbox). Same
          // pattern FeedContent.tsx's own loadError branch and
          // VideoFeedContent.tsx's own error branch already use.
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <RefreshCw className="h-10 w-10 text-muted" />
            <p className="font-nunito text-sm text-muted">
              Abeg we no fit load notifications — check your connection.
            </p>
            <button
              type="button"
              onClick={() => void fetchAll()}
              className="rounded-full bg-brand px-4 py-2 font-nunito text-sm font-semibold text-white transition hover:bg-brand-dark"
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <Image src={KappyWaving} alt="" className="h-24 w-auto" />
            <p className="font-nunito text-sm font-semibold text-muted">Nothing here yet — Kappy go holler you when something happens</p>
          </div>
        )}
      </div>

      <EDeyHotComposer
        open={hotComposerOpen}
        onClose={() => setHotComposerOpen(false)}
        initialText={hotComposerPrefill}
        placeholderOverride={hotComposerPlaceholder}
        birthdayWishFor={hotComposerWishFor}
        // Always true here, no separate flag needed — this instance only
        // ever opens via a birthday notification tap (see openHotComposer
        // above), never a normal compose path.
        showConfettiOnOpen
      />
    </div>
  );
}
