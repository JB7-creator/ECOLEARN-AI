import { useState } from "react";
import { AlertTriangle, CheckCircle2, LogOut, ShieldCheck } from "lucide-react";
import { SELF_SELECTABLE_ROLES, type SelfSelectableRole } from "../api/client";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { BrandWordmark } from "../components/ui";

/** Blocking one-time step for freshly provisioned accounts (OAuth signups):
 *  the workspace stays unreachable until a non-privileged workspace role is
 *  chosen. The backend validates the choice, allows it exactly once, and
 *  audits it — administrator access is never self-selectable. */
export function RoleSelection() {
  const { user, submitWorkspaceRole, signOut, loading, authError } = useAuth();
  const [selectedRole, setSelectedRole] = useState<SelfSelectableRole | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const errorMessage = localError ?? authError;

  const handleConfirm = async () => {
    if (!selectedRole) {
      setLocalError("Select your workspace role to continue.");
      return;
    }
    setLocalError(null);
    setSubmitted(true);
    const ok = await submitWorkspaceRole(selectedRole);
    if (!ok) setSubmitted(false);
  };

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#0C241B] px-4 py-10 text-[#EDF3EF]">
      <div className="w-full max-w-xl">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandWordmark width={220} />
          <p className="inline-flex items-center gap-2 rounded-full border border-[#2B624A] bg-[#143628] px-3 py-1.5 text-[11px] font-semibold text-[#B7D6A4]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            One-time account setup
          </p>
        </div>

        <div className="mt-6 rounded-[14px] border border-[#2B624A] bg-[#143628] p-5 shadow-[0_24px_80px_rgba(7,24,15,0.38)] sm:p-7">
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">Choose your workspace role</h1>
          <p className="mt-2 text-sm leading-5 text-[#B7CBC0]">
            Welcome{user?.displayName ? `, ${user.displayName}` : ""}. Pick the workspace that fits what you do —
            this choice is saved once. You can explore the other workspaces later, and an administrator can adjust
            your role if your work changes.
          </p>

          {errorMessage ? (
            <div role="alert" className="mt-5 flex items-start gap-2 rounded-[7px] border border-[#E5884A] bg-[#29170E] px-3 py-2.5 text-sm text-[#FFCAA5]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <fieldset className="mt-5" disabled={loading || submitted}>
            <legend className="text-sm font-semibold text-[#EDF3EF]">Workspace role</legend>
            <div className="mt-3 space-y-2">
              {SELF_SELECTABLE_ROLES.map((role) => {
                const selected = selectedRole === role;
                return (
                  <label
                    key={role}
                    className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-[7px] border px-3 py-2.5 transition-colors hover:border-[#E87A33]/60 has-[input:focus-visible]:outline has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-[#E87A33] ${
                      selected ? "border-[#E87A33] bg-[#29170E]" : "border-[#2B624A] bg-[#0C241B]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="onboarding-workspace-role"
                      value={role}
                      checked={selected}
                      onChange={() => { setSelectedRole(role); setLocalError(null); }}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#E87A33]"
                    />
                    <span className="min-w-0">
                      <span className={`block text-sm font-semibold ${selected ? "text-white" : "text-[#EDF3EF]"}`}>
                        {ROLE_LABELS[role]}
                      </span>
                      <span className="mt-0.5 block text-xs leading-4 text-[#B7CBC0]">
                        {ROLE_DESCRIPTIONS[role]}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-[#9EB9AA]">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B7D6A4]" aria-hidden="true" />
            <span>
              Administrator accounts are provisioned by the institution and cannot be selected here. This choice is
              recorded in the audit log.
            </span>
          </p>

          <button
            type="button"
            disabled={loading || submitted || !selectedRole}
            onClick={() => void handleConfirm()}
            className="mt-5 min-h-11 w-full rounded-[7px] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E87A33] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading || submitted
              ? "Saving your workspace…"
              : selectedRole
                ? `Continue as ${ROLE_LABELS[selectedRole]}`
                : "Select a role to continue"}
          </button>

          <button
            type="button"
            disabled={loading || submitted}
            onClick={() => void signOut()}
            className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-[7px] text-sm font-semibold text-[#B7CBC0] transition-colors hover:bg-[#1B4332] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out instead
          </button>
        </div>
      </div>
    </main>
  );
}
