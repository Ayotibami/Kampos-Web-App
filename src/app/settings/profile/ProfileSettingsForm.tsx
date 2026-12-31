"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SettingsPageShell } from "@/components/settings/SettingsPageShell";
import { ProfileSettingsSkeleton } from "./ProfileSettingsSkeleton";
import { TextInput } from "@/components/ui/TextInput";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Modal } from "@/components/ui/Modal";
import { ErrorModal, SuccessModal, ConfirmModal } from "@/components/ui/FeedbackModal";
import { AlertTriangle, Camera, DeleteIconFill, Plus, Lock, EditIconFill } from "@/components/ui/icons";
import { api, apiErrorMessage } from "@/lib/api";
import { hardNavigate } from "@/lib/hardNavigate";
import { validateName } from "@/lib/validation";
import { LIMITS } from "@/lib/brand";
import { monthYear } from "@/lib/format";
import { useAuthStore } from "@/stores/authStore";
import { useProfileStore } from "@/stores/profileStore";
import { useUnsavedChangesStore } from "@/stores/unsavedChangesStore";
import { markProfileUpdated } from "@/lib/profileFreshness";
import { cacheDelete } from "@/lib/dataCache";
import { env } from "@/lib/env";
import { HOBBIES, HOBBY_EMOJI } from "@/lib/hobbies";
import { BirthdayPicker, BIRTHDAY_MONTHS, BIRTHDAY_DAYS_IN_MONTH, daysUntilBirthday, computeBirthdayAccess } from "@/components/settings/BirthdayPicker";
import { ConfettiBurst } from "@/components/ui/ConfettiBurst";
import { shrinkImage } from "@/lib/imageShrink";

const LEVELS = ["100", "200", "300", "400", "500", "600"];
const MAX_HOBBIES = 6;

function bioCountColor(len: number): string {
  if (len === 0) return "var(--color-muted)";
  if (len < 125) return "var(--color-success)";
  if (len < 220) return "var(--color-warning)";
  return "var(--color-danger)";
}

/** "We'll celebrate you in 131 days — March 14" (or the today/tomorrow
 * special cases) — shared between the modal's live preview and the
 * confirmed banner on the main page so the phrasing never drifts between
 * the two. */
function celebrateLine(month: number, day: number): string {
  const date = `${BIRTHDAY_MONTHS[month]} ${day + 1}`;
  const days = daysUntilBirthday(month, day);
  if (days === 0) return `Today's the day — ${date}!`;
  if (days === 1) return `We'll celebrate you tomorrow — ${date}`;
  return `We'll celebrate you in ${days} days — ${date}`;
}

/** "University of Lagos (UNILAG)" — falls back to the bare tag if the
 * profile fetch's joined name is missing for some reason. */
function tagLabel(name: string | null | undefined, tag: string | null | undefined): string {
  if (name && tag) return `${name} (${tag.toUpperCase()})`;
  return tag ?? "—";
}

/**
 * Profile Settings — first/last name, level, bio, avatar for the signed-in
 * user's own student profile. Only students can create profiles today (the
 * setup wizard only builds a StudentProfilePayload), so kreator/kompany/
 * school profile types get a "not yet" placeholder rather than a form for
 * fields that don't exist on their profile shape.
 */
export function ProfileSettingsForm() {
  const router = useRouter();
  const avitag = useAuthStore((s) => s.avitag);
  const profileType = useAuthStore((s) => s.profileType);
  const logout = useAuthStore((s) => s.logout);
  const getStudentProfile = useProfileStore((s) => s.getStudentProfile);
  const updateStudentProfile = useProfileStore((s) => s.updateStudentProfile);
  const deactivateProfile = useProfileStore((s) => s.deactivateProfile);
  const deleteProfileAction = useProfileStore((s) => s.deleteProfile);

  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [level, setLevel] = useState<string | null>(null);
  const [bio, setBio] = useState("");
  const [hobbies, setHobbies] = useState<string[]>([]);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  // Its own dedicated endpoint (PATCH /profiles/students/:avitag/birthday),
  // not part of baseline/isDirty/performSave below — it has its own
  // save-time lock/cap logic the generic "Save details" flow knows nothing
  // about, same reasoning it gets its own small self-contained save/skip
  // pair in the UI instead of joining the main save button.
  const [birthMonth, setBirthMonth] = useState<number | null>(null);
  const [birthDay, setBirthDay] = useState<number | null>(null);
  const [birthdayConfirmed, setBirthdayConfirmed] = useState(false);
  const [birthdayEditsRemaining, setBirthdayEditsRemaining] = useState(3);
  const [birthdayLockedUntil, setBirthdayLockedUntil] = useState<Date | null>(null);
  const [savingBirthday, setSavingBirthday] = useState(false);
  const [showBirthdayModal, setShowBirthdayModal] = useState(false);
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  // Full display labels ("University of Lagos (UNILAG)"), not raw tags —
  // the profile fetch's GET /profiles/students/:avitag now joins campus/major
  // by tag server-side (repo.ts findByAvitag) and returns campus_name/
  // major_name alongside the tags, so no separate reference-list fetch or
  // client-side matching is needed here. Not directly editable here — see
  // SchoolStep/AcademicsStep in the setup wizard for the picker to reuse
  // once school/major changes get their own deliberate flow.
  const [schoolLabel, setSchoolLabel] = useState("—");
  const [majorLabel, setMajorLabel] = useState("—");
  // The as-loaded/as-saved values — compared against the live fields below
  // to compute isDirty, which drives the unsaved-changes guard. Updated
  // after every successful load and every successful save.
  const [baseline, setBaseline] = useState<{
    firstName: string;
    lastName: string;
    level: string | null;
    bio: string;
    hobbies: string[];
    imageUrl: string | null;
  } | null>(null);

  const [uploadingImage, setUploadingImage] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string>();
  const [showError, setShowError] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  const [showUnsavedModal, setShowUnsavedModal] = useState(false);
  const [savingFromModal, setSavingFromModal] = useState(false);
  const pendingProceedRef = useRef<(() => void) | null>(null);
  const setGuard = useUnsavedChangesStore((s) => s.setGuard);

  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingProfile, setDeletingProfile] = useState(false);

  const loadProfile = useCallback(async () => {
    // Non-student profile types render their own "not available yet" branch
    // below (checked ahead of the loading spinner) without ever needing
    // loadingProfile flipped — nothing to fetch for them here.
    if (!avitag || profileType !== "student") return;
    try {
      const profile = await getStudentProfile(avitag);
      if (!profile) return;
      const next = {
        firstName: String(profile.first_name ?? ""),
        lastName: String(profile.last_name ?? ""),
        level: profile.level != null ? String(profile.level) : null,
        bio: String(profile.bio ?? ""),
        hobbies: Array.isArray(profile.hobbies) ? (profile.hobbies as string[]) : [],
        imageUrl: (profile.image_url as string | null | undefined) ?? null,
      };
      setFirstName(next.firstName);
      setLastName(next.lastName);
      setLevel(next.level);
      setBio(next.bio);
      setHobbies(next.hobbies);
      setImageUrl(next.imageUrl);
      setBaseline(next);
      setCreatedAt((profile.created_at as string | undefined) ?? null);
      setSchoolLabel(tagLabel(profile.campus_name as string | null, profile.campus_tag as string | null));
      setMajorLabel(tagLabel(profile.major_name as string | null, profile.major_tag as string | null));

      // DB stores month/day 1-indexed (real calendar numbers); the picker
      // and every display line here use 0-indexed, same convention as
      // array indices — converted right at the boundary, once.
      const rawMonth = profile.birth_month as number | null | undefined;
      const rawDay = profile.birth_day as number | null | undefined;
      const hasBirthday = rawMonth != null && rawDay != null;
      setBirthMonth(hasBirthday ? rawMonth! - 1 : null);
      setBirthDay(hasBirthday ? rawDay! - 1 : null);
      setBirthdayConfirmed(hasBirthday);
      const access = computeBirthdayAccess(
        (profile.birthday_edit_count as number | undefined) ?? 0,
        (profile.birthday_last_celebrated_at as string | null | undefined) ?? null,
      );
      setBirthdayEditsRemaining(access.editsRemaining);
      setBirthdayLockedUntil(access.lockedUntil);
    } catch (err) {
      setLoadError(apiErrorMessage(err, "Failed to load your profile"));
    } finally {
      setLoadingProfile(false);
    }
  }, [avitag, profileType, getStudentProfile]);

  useEffect(() => {
    void loadProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avitag, profileType]);

  // Arrays are never reference-equal even with identical contents, and
  // selection order doesn't mean anything here — sorted-and-stringified is
  // the simplest correct comparison at this list's size (max MAX_HOBBIES).
  const hobbiesChanged =
    !!baseline &&
    JSON.stringify([...hobbies].sort()) !== JSON.stringify([...baseline.hobbies].sort());

  const isDirty =
    !!baseline &&
    (firstName !== baseline.firstName ||
      lastName !== baseline.lastName ||
      level !== baseline.level ||
      bio !== baseline.bio ||
      hobbiesChanged ||
      imageUrl !== baseline.imageUrl);

  const toggleHobby = (h: string) => {
    setHobbies((prev) =>
      prev.includes(h) ? prev.filter((x) => x !== h) : prev.length >= MAX_HOBBIES ? prev : [...prev, h],
    );
  };

  // Registers/clears the guard SettingsHeader's back arrow and SettingsRail's
  // links call before navigating away from this page — see
  // stores/unsavedChangesStore.ts. Only active while there's actually
  // something unsaved; cleared on unmount either way.
  useEffect(() => {
    if (!isDirty) {
      setGuard(null);
      return;
    }
    setGuard((proceed) => {
      pendingProceedRef.current = proceed;
      setShowUnsavedModal(true);
    });
    return () => setGuard(null);
  }, [isDirty, setGuard]);

  // Covers hard navigation the guard above can't (closing the tab,
  // refreshing, typing a new URL) — browser-controlled generic text, no
  // custom UI possible here by design (a security restriction, not a
  // choice this app can override).
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Uploaded the instant it's picked, same as the setup wizard's avatar step
  // — a real Cloudinary URL is what gets saved, not the picked File itself.
  const onPickAvatar = async (file: File | undefined) => {
    if (!file) return;
    setImageUrl(URL.createObjectURL(file));
    setUploadingImage(true);
    try {
      // The preview above uses the original instantly; what's actually sent is
      // the shrunk copy (a phone photo is ~6 MB, ~0.5 MB after). Never worse
      // than the original — anything it can't improve comes back as-is.
      const toSend = await shrinkImage(file);
      const fd = new FormData();
      fd.append("image", toSend, toSend.name);
      const res = await api.post<{ success: boolean; url?: string }>("/profiles/avatar-preupload", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (!res.data?.url) throw new Error("Upload failed");
      setImageUrl(res.data.url);
    } catch (err) {
      setMessage(apiErrorMessage(err, "Failed to upload photo"));
      setShowError(true);
    } finally {
      setUploadingImage(false);
    }
  };

  // Shared by the main "Save details" button and the unsaved-changes
  // modal's "Save" option. Returns whether it actually succeeded, so each
  // caller can decide what happens next (show the success modal vs. resume
  // the navigation that was waiting on this).
  const performSave = async (): Promise<boolean> => {
    if (!avitag) return false;
    const nameError = validateName(firstName, lastName);
    if (nameError) {
      setMessage(nameError);
      setShowError(true);
      return false;
    }
    try {
      await updateStudentProfile(avitag, {
        first_name: firstName.trim().replace(/\s+/g, " "),
        last_name: lastName.trim().replace(/\s+/g, " "),
        ...(level ? { level: Number(level) } : {}),
        bio: bio.trim(),
        hobbies,
        // A still-uploading/blob preview never gets sent — only a real,
        // already-uploaded Cloudinary URL is a valid image_url.
        ...(imageUrl && !imageUrl.startsWith("blob:") ? { image_url: imageUrl } : {}),
      });
      setBaseline({ firstName, lastName, level, bio, hobbies, imageUrl });
      // Other pages showing this same profile (own profile page, feed) can
      // be sitting on a client-cached pre-edit snapshot for up to 5 minutes
      // (see profileFreshness.ts) — flag that a real edit just happened so
      // whichever one gets visited next knows to self-refresh once.
      markProfileUpdated();
      return true;
    } catch (err) {
      setMessage(apiErrorMessage(err, "Failed to save changes"));
      setShowError(true);
      return false;
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const ok = await performSave();
    setSaving(false);
    if (ok) setShowSuccess(true);
  };

  // Its own save path, separate from performSave/handleSave above — see
  // this component's own doc comment on the birthMonth/birthDay state for
  // why. month/day go out 1-indexed (real calendar numbers) to match what
  // the backend's schema and student_profiles columns actually store;
  // everywhere else in this component stays 0-indexed.
  const handleSaveBirthday = async () => {
    if (birthMonth === null || birthDay === null || !avitag) return;
    setSavingBirthday(true);
    try {
      const res = await api.patch<{
        success: boolean;
        data?: { birth_month: number; birth_day: number; birthday_edit_count: number; edits_remaining: number };
      }>(`/profiles/students/${avitag}/birthday`, { month: birthMonth + 1, day: birthDay + 1 });
      // Without this, the next load of this page (or anywhere else that
      // reads this same cached profile, e.g. the profile view) serves the
      // 5-minute client cache from BEFORE this save — same cache
      // invalidation updateStudentProfile's own PUT path already does,
      // just also needed here since this hits the API directly instead of
      // going through that store action.
      cacheDelete(`GET:/profiles/students/${avitag}`).catch(() => {});
      markProfileUpdated();
      setBirthdayEditsRemaining(res.data?.data?.edits_remaining ?? 0);
      // A save that just succeeded can't also be mid-lock — the lock only
      // ever applies BEFORE a save is allowed to happen at all (the backend
      // would have rejected this call instead of returning success).
      setBirthdayLockedUntil(null);
      setBirthdayConfirmed(true);
      setShowBirthdayModal(false);
    } catch (err) {
      setMessage(apiErrorMessage(err, "Couldn't save your birthday"));
      setShowError(true);
    } finally {
      setSavingBirthday(false);
    }
  };

  // Resumes whatever navigation was waiting (SettingsHeader's back arrow /
  // SettingsRail's links) once the choice is made — discard just proceeds,
  // save only proceeds if it actually succeeded (a failed save leaves the
  // modal closed and ErrorModal visible instead, same as the main button).
  const resumePendingNavigation = () => {
    const proceed = pendingProceedRef.current;
    pendingProceedRef.current = null;
    setGuard(null);
    proceed?.();
  };

  const handleDiscardUnsaved = () => {
    setShowUnsavedModal(false);
    resumePendingNavigation();
  };

  const handleSaveFromUnsavedModal = async () => {
    setSavingFromModal(true);
    const ok = await performSave();
    setSavingFromModal(false);
    setShowUnsavedModal(false);
    if (ok) resumePendingNavigation();
  };

  // Both end the session the same way account-level deactivate/delete
  // already do (Settings > Account) — logging out and forcing a fresh
  // login is what guarantees the JWT's own avitag claim actually clears
  // (a fresh login never bakes one in), rather than leaving a client-side
  // "no active profile" belief mismatched against a cookie that still
  // names this now-deactivated/deleted avitag as active. There's no
  // profile-switcher in this app yet to hand them straight to another
  // profile even if they have one — logging back in re-resolves the gate
  // fresh either way.
  const handleDeactivateProfile = async () => {
    if (!avitag || !profileType) return;
    setDeactivating(true);
    try {
      await deactivateProfile(profileType, avitag);
      await logout();
      hardNavigate("/login");
    } catch (err) {
      setDeactivating(false);
      setShowDeactivateConfirm(false);
      setMessage(apiErrorMessage(err, "Failed to deactivate profile"));
      setShowError(true);
    }
  };

  const handleDeleteProfile = async () => {
    if (!avitag || !profileType) return;
    setDeletingProfile(true);
    try {
      await deleteProfileAction(profileType, avitag);
      await logout();
      hardNavigate("/login");
    } catch (err) {
      setDeletingProfile(false);
      setShowDeleteConfirm(false);
      setMessage(apiErrorMessage(err, "Failed to delete profile"));
      setShowError(true);
    }
  };

  // Defined once, used in both the "not student" placeholder branch below
  // and the full student form branch further down — deactivating/deleting
  // your own profile doesn't need editable fields to exist for that type,
  // so this isn't gated behind the same "student only" restriction the
  // rest of this page's form fields are.
  const dangerZone = (
    <>
      <ConfirmModal
        open={showDeactivateConfirm}
        onClose={() => (deactivating ? undefined : setShowDeactivateConfirm(false))}
        onConfirm={handleDeactivateProfile}
        title="Deactivate this profile?"
        message="This go log you out and switch this profile off — nothing dey deleted. Log back in whenever you're ready and we'll turn it right back on for you."
        confirmLabel="Deactivate"
        icon={<AlertTriangle size={24} strokeWidth={2} />}
        loading={deactivating}
      />
      <ConfirmModal
        open={showDeleteConfirm}
        onClose={() => (deletingProfile ? undefined : setShowDeleteConfirm(false))}
        onConfirm={handleDeleteProfile}
        title="Delete this profile?"
        message="This can't be undone — this profile and everything on it go be gone for good. If you just want a break, Deactivate above is the reversible option."
        confirmLabel="Delete"
        icon={<DeleteIconFill size={24} weight="fill" />}
        loading={deletingProfile}
      />
      <section className="flex flex-col gap-4 border-t border-line/70 pt-8">
        <div>
          <h2 className="font-nunito text-sm font-bold text-danger">Danger zone</h2>
          <p className="mt-1 font-nunito text-sm text-muted">
            Deactivating logs you out and switches this profile off temporarily — nothing is deleted, and
            logging back in turns it right back on. Deleting is permanent.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            fullWidth={false}
            className="!border-warning !text-warning hover:!bg-warning/10"
            onClick={() => setShowDeactivateConfirm(true)}
          >
            Deactivate Profile
          </Button>
          <Button
            variant="secondary"
            fullWidth={false}
            className="!border-danger !text-danger hover:!bg-danger/5"
            onClick={() => setShowDeleteConfirm(true)}
          >
            <DeleteIconFill className="h-3.5 w-3.5" weight="fill" />
            Delete Profile
          </Button>
        </div>
      </section>
    </>
  );

  if (avitag && profileType && profileType !== "student") {
    return (
      <>
        <ErrorModal open={showError} onClose={() => setShowError(false)} message={message} />
        <SettingsPageShell title="Profile" backHref="/settings">
          <div className="flex flex-1 flex-col gap-8">
            <div className="flex flex-1 items-center justify-center text-center">
              <p className="font-nunito text-sm text-muted">Editing dey come soon for this profile type.</p>
            </div>
            {dangerZone}
          </div>
        </SettingsPageShell>
      </>
    );
  }

  if (loadingProfile) {
    return (
      <SettingsPageShell title="Profile" backHref="/settings">
        <ProfileSettingsSkeleton />
      </SettingsPageShell>
    );
  }

  if (loadError) {
    return (
      <SettingsPageShell title="Profile" backHref="/settings">
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <p className="font-nunito text-sm text-muted">
            We encountered an issue fetching your profile. Relax, it&apos;s our fault.
          </p>
          <Button fullWidth={false} onClick={() => void loadProfile()}>
            Try again
          </Button>
        </div>
      </SettingsPageShell>
    );
  }

  return (
    <>
      <SuccessModal
        open={showSuccess}
        onClose={() => setShowSuccess(false)}
        message="Your profile don update!"
        onConfirm={() => {
          setShowSuccess(false);
          router.push("/settings");
        }}
      />
      <Modal open={showUnsavedModal} onClose={() => setShowUnsavedModal(false)}>
        <div className="rounded-3xl bg-surface-2 p-6 text-center shadow-2xl">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-warning/15 text-2xl">
            ✍️
          </div>
          <p className="mb-1.5 font-nunito text-sm font-semibold text-ink">Save before you go?</p>
          <p className="mb-5 font-nunito text-sm text-muted">
            You&apos;ve made changes on this page that haven&apos;t been saved yet.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={handleDiscardUnsaved} disabled={savingFromModal}>
              Discard
            </Button>
            <Button className="flex-1" loading={savingFromModal} onClick={() => void handleSaveFromUnsavedModal()}>
              Save
            </Button>
          </div>
        </div>
      </Modal>
      <ErrorModal open={showError} onClose={() => setShowError(false)} message={message} />
      <SettingsPageShell title="Profile" backHref="/settings">
        <div className="flex flex-col gap-10">
          <section className="flex flex-col items-center gap-3 border-b border-line/70 pb-8 text-center">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label={imageUrl ? "Change photo" : "Choose photo"}
                className="relative rounded-full transition-transform active:scale-95"
              >
                <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-brand p-0.5">
                  <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-brand/10">
                    {imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={imageUrl} alt="Your avatar" className="h-full w-full object-cover" />
                    ) : (
                      <Camera className="h-8 w-8 text-brand" />
                    )}
                    {uploadingImage && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                        <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      </div>
                    )}
                  </div>
                </div>
                <div
                  aria-hidden
                  className="absolute -bottom-1 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-brand ring-4 ring-surface"
                >
                  {imageUrl ? (
                    <EditIconFill className="h-4 w-4 text-white" weight="fill" />
                  ) : (
                    <Plus className="h-4 w-4 text-white" />
                  )}
                </div>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => void onPickAvatar(e.target.files?.[0])}
              />
            </div>
            {avitag && <p className="font-nunito text-sm font-semibold text-brand">{avitag}</p>}
            {createdAt && <p className="font-nunito text-xs text-muted">Joined since {monthYear(createdAt)}</p>}
          </section>

          <section className="flex flex-col gap-5">
            <div>
              <h2 className="font-nunito text-sm font-bold text-ink">Basic Info</h2>
              <p className="mt-1 font-nunito text-sm text-muted">This is how other students recognize you.</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="font-nunito text-sm text-muted">First Name</span>
              <TextInput value={firstName} onChange={setFirstName} placeholder="First Name" maxLength={30} />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="font-nunito text-sm text-muted">Last Name</span>
              <TextInput value={lastName} onChange={setLastName} placeholder="Last Name" maxLength={30} />
            </div>
          </section>

          <section className="flex flex-col gap-5">
            <div>
              <h2 className="font-nunito text-sm font-bold text-ink">Academic Info</h2>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-nunito text-sm text-muted">School</span>
              <div className="flex items-center gap-3 rounded-2xl border border-line/70 bg-line/10 px-4 py-3.5 opacity-70">
                <span className="min-w-0 flex-1 truncate font-nunito text-sm text-ink">{schoolLabel}</span>
                <Lock className="h-4 w-4 shrink-0 text-faint" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-nunito text-sm text-muted">Major</span>
              <div className="flex items-center gap-3 rounded-2xl border border-line/70 bg-line/10 px-4 py-3.5 opacity-70">
                <span className="min-w-0 flex-1 truncate font-nunito text-sm text-ink">{majorLabel}</span>
                <Lock className="h-4 w-4 shrink-0 text-faint" />
              </div>
            </div>

            <p className="-mt-2 font-nunito text-xs text-muted">
              Your school and major are one-time — they shape your feed and how other students find and
              recognize you, so they&apos;re not meant to change anyhow, same as real life. Got a genuine
              reason to update yours?{" "}
              <a
                href={env.CONTACT_URL}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-brand hover:underline"
              >
                Reach out to us
              </a>
              .
            </p>

            <div className="flex flex-col gap-2">
              <span className="font-nunito text-sm text-muted">Level</span>
              <div className="flex flex-wrap gap-2">
                {LEVELS.map((lvl) => (
                  <Chip key={lvl} selected={level === lvl} onClick={() => setLevel(lvl)}>
                    {lvl} lvl
                  </Chip>
                ))}
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-6">
            <h2 className="font-nunito text-sm font-bold text-ink">Tell us more</h2>

            <div className="flex flex-col gap-1">
              <span className="mb-1 font-nunito text-sm text-muted">Bio</span>
              <div className="rounded-3xl border border-line p-4">
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={LIMITS.bio}
                  rows={4}
                  placeholder="Oya, yarn small about yourself na 😌"
                  className="w-full resize-none bg-transparent font-nunito text-sm text-ink outline-none placeholder:text-faint"
                />
              </div>
              <p className="mt-1 text-right font-nunito text-sm font-bold" style={{ color: bioCountColor(bio.length) }}>
                {bio.length}/{LIMITS.bio}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-nunito text-sm font-bold text-muted">Hobbies</span>
              <p className="-mt-1 font-nunito text-xs text-muted">
                Pick up to {MAX_HOBBIES} — shows other students what you&apos;re actually about.
              </p>
              <div className="flex flex-wrap gap-2">
                {HOBBIES.map((h) => (
                  <Chip key={h} selected={hobbies.includes(h)} onClick={() => toggleHobby(h)}>
                    <span className="inline-flex items-center gap-1.5">
                      {/* Fixed white backing, not the emoji's own (inconsistent)
                          colors — some emoji (Chess's ♟️, for one) render as
                          plain dark line art rather than a full-color picture,
                          which nearly vanishes once selected turns this pill's
                          background solid brand-blue. A white circle behind
                          every emoji makes all of them legible regardless of
                          how any individual glyph happens to render. */}
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] leading-none">
                        {HOBBY_EMOJI[h]}
                      </span>
                      {h}
                    </span>
                  </Chip>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <span className="font-nunito text-sm font-bold text-muted">Baiday Wishes</span>
              <p className="-mt-2 max-w-[40ch] font-nunito text-xs text-muted">
                If you want Kappy to wish you on your birthday and let everyone know it&apos;s your day —
                and maybe, just maybe, drop you a gift too — oya, tell us your birthday and we&apos;ll put
                Kappy to work. It&apos;s totally optional, and you can remove it anytime. Setting your
                birthday means you&apos;re okay with us telling other students about it and making it
                public.
              </p>

              {birthMonth !== null && birthDay !== null && birthdayConfirmed ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-surface-2 px-4 py-3.5">
                  <span key={`${birthMonth}-${birthDay}-confirmed`} className="relative text-lg">
                    🎉
                    <ConfettiBurst />
                  </span>
                  <span className="min-w-0 flex-1 font-nunito text-sm font-bold text-ink">
                    {celebrateLine(birthMonth, birthDay)}
                  </span>
                  {birthdayEditsRemaining > 0 && !birthdayLockedUntil && (
                    <button
                      type="button"
                      onClick={() => setShowBirthdayModal(true)}
                      className="shrink-0 font-nunito text-[13px] font-bold text-brand hover:underline"
                    >
                      Change
                    </button>
                  )}
                </div>
                {/* Only ever shown once there's genuinely nothing left to
                    change — not shown at all while edits remain, so this
                    never reads as a threat hanging over a normal save. */}
                {birthdayLockedUntil ? (
                  <p className="px-1 font-nunito text-xs text-faint">
                    You can change this again after {monthYear(birthdayLockedUntil.toISOString())}.
                  </p>
                ) : birthdayEditsRemaining <= 0 ? (
                  <p className="px-1 font-nunito text-xs text-faint">
                    You&apos;ve used all 3 changes for now — they reopen a year after your birthday.
                  </p>
                ) : null}
              </div>
            ) : (
              <Button fullWidth={false} className="!px-6" onClick={() => setShowBirthdayModal(true)}>
                Tell us your birthday
              </Button>
            )}
            </div>
          </section>

          <Modal open={showBirthdayModal} onClose={() => setShowBirthdayModal(false)} variant="sheet" desktopCenter>
            <div className="rounded-t-[26px] bg-surface-2 px-6 pb-6 pt-5 md:rounded-[26px]">
              <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-line md:hidden" />
              <h3 className="mb-1 font-nunito text-base font-extrabold text-ink">Baiday Wishes</h3>
              <p className="mb-4 font-nunito text-[13px] text-muted">
                Scroll to set your month and day — no year needed.
              </p>

              <div className="flex flex-col gap-3.5 rounded-3xl border border-line bg-surface px-3 pb-3 pt-4">
                <BirthdayPicker
                  month={birthMonth}
                  day={birthDay}
                  onMonthChange={(m) => {
                    setBirthMonth(m);
                    // Functional update — always reads the true-latest day
                    // state when this actually applies, never a value
                    // captured back when this callback was created. See
                    // BirthdayPicker's own doc comment for why that
                    // distinction is what stops the two wheels' independent
                    // settle timers from racing each other.
                    setBirthDay((prevDay) =>
                      prevDay !== null ? Math.min(prevDay, BIRTHDAY_DAYS_IN_MONTH[m] - 1) : prevDay,
                    );
                  }}
                  onDayChange={setBirthDay}
                />
                <div className="flex min-h-[20px] items-center gap-2 px-1 font-nunito text-[13px] font-bold">
                  {birthMonth !== null && birthDay !== null ? (
                    <>
                      <span key={`${birthMonth}-${birthDay}-picker`} className="relative">
                        🎉
                        <ConfettiBurst size={4} />
                      </span>
                      <span className="text-ink">{celebrateLine(birthMonth, birthDay)}</span>
                    </>
                  ) : (
                    <>
                      <span>👆</span>
                      <span className="text-muted">Scroll to set your month and day</span>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-center gap-3.5">
                <Button
                  className="!px-6"
                  fullWidth={false}
                  loading={savingBirthday}
                  disabled={birthMonth === null || birthDay === null || savingBirthday}
                  onClick={() => void handleSaveBirthday()}
                >
                  Wish me o
                </Button>
                <button
                  type="button"
                  disabled={savingBirthday}
                  onClick={() => setShowBirthdayModal(false)}
                  className="font-nunito text-[13.5px] font-bold text-faint hover:text-muted disabled:opacity-50"
                >
                  Later things
                </button>
              </div>

              {/* Lets people see the real cap coming before they hit it,
                  rather than only finding out from a rejected save. */}
              <p className="mt-3 text-center font-nunito text-xs text-faint">
                {birthdayEditsRemaining} {birthdayEditsRemaining === 1 ? "edit" : "edits"} left before your
                next celebration
              </p>
            </div>
          </Modal>

        <Button onClick={handleSave} loading={saving} disabled={uploadingImage}>
          Save details
        </Button>

        {dangerZone}
        </div>
      </SettingsPageShell>
    </>
  );
}
