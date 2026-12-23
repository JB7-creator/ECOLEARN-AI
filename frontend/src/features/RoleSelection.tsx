import { useState } from "react";
import { AlertTriangle, CheckCircle2, LogOut, ShieldCheck } from "lucide-react";
import { SELF_SELECTABLE_ROLES, type SelfSelectableRole } from "../api/client";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, useAuth } from "../auth/AuthContext";
import { BrandWordmark } from "../components/ui";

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
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#F7F9F8] px-4 py-10 text-[#0C241B]">
      <div className="view-enter w-full max-w-xl">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandWordmark tone="light" width={220} />
          <p className="inline-flex items-center gap-2 rounded-full border border-[#C2DACB] bg-[#E8F3EC] px-3 py-1 text-xs font-semibold text-[#143628]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
            One-time account setup
          </p>
        </div>

        <div className="eco-card mt-6 p-6 sm:p-8">
          <h1 className="font-display text-2xl font-bold text-[#0C241B] sm:text-3xl">
            Choose your workspace role
          </h1>
          <p className="mt-2 text-sm leading-6 text-[#52645A]">
            Welcome{user?.displayName ? `, ${user.displayName}` : ""}. Pick the workspace that fits what you do —
            this choice is saved once. An administrator can adjust your role later if your responsibilities change.
          </p>

          {errorMessage ? (
            <div role="alert" className="mt-5 flex items-start gap-2 rounded-[8px] border border-[#E6B993] bg-[#FFF4EB] px-3.5 py-2.5 text-sm text-[#7A3109]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <fieldset className="mt-5" disabled={loading || submitted}>
            <legend className="text-sm font-semibold text-[#0C241B]">Workspace role</legend>
            <div className="mt-3 space-y-2.5">
              {SELF_SELECTABLE_ROLES.map((role) => {
                const selected = selectedRole === role;
                return (
                  <label
                    key={role}
                    className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-[10px] border px-4 py-3 transition-all ${
                      selected
                        ? "border-[#B84E10] bg-[#FFF4EB] shadow-sm"
                        : "border-[#DFE6E1] bg-white hover:border-[#B6C5BC] hover:bg-[#F7F9F8]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="onboarding-workspace-role"
                      value={role}
                      checked={selected}
                      onChange={() => {
                        setSelectedRole(role);
                        setLocalError(null);
                      }}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#B84E10]"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[#0C241B]">
                        {ROLE_LABELS[role]}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-[#566B60]">
                        {ROLE_DESCRIPTIONS[role]}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-[#566B60]">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1B4332]" aria-hidden="true" />
            <span>
              Administrator accounts are provisioned by the institution and cannot be selected here. This choice is
              recorded in the audit log.
            </span>
          </p>

          <button
            type="button"
            disabled={loading || submitted || !selectedRole}
            onClick={() => void handleConfirm()}
            className="mt-5 min-h-11 w-full rounded-[10px] bg-[#B84E10] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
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
            className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-[10px] text-sm font-semibold text-[#566B60] transition-colors hover:bg-[#EFF3F0] hover:text-[#0C241B] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out instead
          </button>
        </div>
      </div>
    </main>
  );
}
