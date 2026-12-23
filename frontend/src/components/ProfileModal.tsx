import { AlertTriangle, CheckCircle2, Lock, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { updateMyProfile } from "../api/student";
import { ROLE_LABELS, useAuth } from "../auth/AuthContext";

export function ProfileModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { user, updateDisplayName } = useAuth();
  const [fullName, setFullName] = useState(user?.displayName ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFullName(user?.displayName ?? "");
      setError(null);
      setSavedMessage(null);
    }
  }, [open, user?.displayName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !user) return null;

  const isPreview = user.previewOnly || !user.token;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isPreview || !user.token) return;
    const trimmed = fullName.trim().replace(/\s+/g, " ");
    if (!trimmed) {
      setError("Full name cannot be blank.");
      return;
    }
    if (trimmed.length > 180) {
      setError("Full name must be 180 characters or fewer.");
      return;
    }
    setSaving(true);
    setError(null);
    setSavedMessage(null);
    try {
      const updated = await updateMyProfile(user.token, trimmed);
      updateDisplayName(updated.full_name);
      setFullName(updated.full_name);
      setSavedMessage("Profile updated and saved to your account.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label="Close profile dialog"
        onClick={onClose}
        className="fixed inset-0 bg-[#0C241B]/45 backdrop-blur-[2px]"
      />
      <div className="view-enter relative z-10 w-full max-w-md overflow-hidden rounded-[16px] border border-[#DFE6E1] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#EDF1EE] px-6 py-4">
          <div>
            <h2 id="profile-modal-title" className="font-display text-lg font-bold text-[#0C241B]">
              Profile settings
            </h2>
            <p className="text-xs text-[#566B60]">Manage your permitted account details.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-[8px] p-1.5 text-[#566B60] hover:bg-[#F2F6F3] hover:text-[#0C241B]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-6">
          {error ? (
            <div role="alert" className="flex items-start gap-2 rounded-[8px] border border-[#E6B993] bg-[#FFF4EB] px-3.5 py-2.5 text-xs text-[#7A3109]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          {savedMessage ? (
            <div role="status" className="flex items-start gap-2 rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3.5 py-2.5 text-xs text-[#143628]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
              <span>{savedMessage}</span>
            </div>
          ) : null}

          <div>
            <label htmlFor="profile-full-name" className="block text-xs font-semibold text-[#344A3F]">
              Full name
            </label>
            <input
              id="profile-full-name"
              type="text"
              required
              maxLength={180}
              disabled={isPreview || saving}
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setError(null);
                setSavedMessage(null);
              }}
              className="mt-1.5 min-h-11 w-full rounded-[9px] border border-[#DCE3DF] bg-white px-3.5 text-sm text-[#0C241B] focus:border-[#B84E10] focus:outline-none disabled:bg-[#F7F9F8] disabled:text-[#687C71]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#344A3F]">
              Authenticated email
            </label>
            <div className="mt-1.5 flex min-h-11 items-center justify-between gap-2 rounded-[9px] border border-[#E6ECE8] bg-[#F7F9F8] px-3.5 text-sm text-[#52645A]">
              <span className="truncate">{user.email}</span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#8FA197]" aria-hidden="true" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#344A3F]">
              Assigned workspace role
            </label>
            <div className="mt-1.5 flex min-h-11 items-center justify-between gap-2 rounded-[9px] border border-[#E6ECE8] bg-[#F7F9F8] px-3.5 text-sm font-medium text-[#1B4332]">
              <span>{ROLE_LABELS[user.role]}</span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#8FA197]" aria-hidden="true" />
            </div>
            <p className="mt-1 text-[11px] text-[#687C71]">
              Email, account ID, and role are protected server-side and cannot be altered here.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 rounded-[9px] border border-[#DCE3DF] bg-white px-4 text-sm font-semibold text-[#344A3F] hover:bg-[#F7F9F8]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={isPreview || saving}
              className="min-h-10 rounded-[9px] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
