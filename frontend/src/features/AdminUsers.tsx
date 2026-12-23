import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert, Users } from "lucide-react";
import {
  ApiError,
  fetchAdminUsers,
  updateUserAccess,
  type AdminUserRow,
  type AdminUsersPage,
  type UserRole,
} from "../api/client";
import { ROLE_LABELS } from "../auth/AuthContext";
import { EmptyDataState } from "../components/ui";

const ALL_ROLES: UserRole[] = [
  "student",
  "educator",
  "waste_staff",
  "facilities_staff",
  "management",
  "admin",
];

const PAGE_SIZE = 25;

export function AdminUsersModule({ token }: { token: string }) {
  const [state, setState] = useState<{
    status: "loading" | "error" | "ready";
    data: AdminUsersPage | null;
    errorMessage: string | null;
    errorStatus: number | null;
  }>({ status: "loading", data: null, errorMessage: null, errorStatus: null });
  const [page, setPage] = useState(1);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [rowNotice, setRowNotice] = useState<{ id: string; text: string } | null>(null);

  const load = useCallback(
    async (targetPage: number) => {
      setState((previous) => ({ ...previous, status: "loading" }));
      try {
        const data = await fetchAdminUsers(token, targetPage, PAGE_SIZE);
        setState({ status: "ready", data, errorMessage: null, errorStatus: null });
      } catch (err) {
        setState({
          status: "error",
          data: null,
          errorStatus: err instanceof ApiError ? err.status : null,
          errorMessage: err instanceof Error ? err.message : "Could not load the user directory.",
        });
      }
    },
    [token]
  );

  useEffect(() => {
    void load(page);
  }, [load, page]);

  const applyUpdate = async (user: AdminUserRow, update: { role?: UserRole; is_active?: boolean }) => {
    setPendingId(user.id);
    setRowNotice(null);
    try {
      const updated = await updateUserAccess(token, user.id, update);
      setState((previous) => {
        if (!previous.data) return previous;
        return {
          ...previous,
          data: {
            ...previous.data,
            items: previous.data.items.map((row) =>
              row.id === updated.id ? { ...row, role: updated.role, is_active: updated.is_active } : row
            ),
          },
        };
      });
      const parts: string[] = [];
      if (update.role !== undefined) parts.push(`role set to ${ROLE_LABELS[updated.role]}`);
      if (update.is_active !== undefined)
        parts.push(updated.is_active ? "account activated" : "account deactivated");
      setRowNotice({ id: user.id, text: `Saved: ${parts.join(", ")} — recorded in the audit log.` });
    } catch (err) {
      setRowNotice({
        id: user.id,
        text: err instanceof Error ? err.message : "The change could not be saved.",
      });
    } finally {
      setPendingId(null);
    }
  };

  if (state.status === "loading" && !state.data) {
    return (
      <div className="space-y-6" aria-busy="true" role="status">
        <Header />
        <div aria-hidden="true" className="eco-card h-64 animate-pulse bg-[#EFF3F0]" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="space-y-6">
        <Header />
        <div role="alert" className="eco-card border-[#E6B993] bg-[#FFF4EB] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
            <ShieldAlert className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
            <span>
              {state.errorStatus === 403
                ? "Administrator access required"
                : "The directory could not be loaded"}
            </span>
          </div>
          <p className="mt-2 break-words text-sm text-[#7A3109]">{state.errorMessage}</p>
          <button
            type="button"
            onClick={() => void load(page)}
            className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#9E3F0B]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const data = state.data;
  if (!data || data.items.length === 0) {
    return (
      <div className="space-y-6">
        <Header />
        <EmptyDataState
          title="No accounts provisioned yet"
          description="Accounts appear here after users register and the backend provisions their profiles at first sign-in."
        />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.page_size));

  return (
    <div className="space-y-5">
      <Header />

      <p className="text-xs leading-5 text-[#566B60]">
        Every change is written to the append-only audit log with your identity. Deactivate rather
        than delete to preserve the accountability trail.
      </p>

      <div className="eco-card overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E8E4] bg-[#F7F9F8] text-xs font-semibold text-[#52645A]">
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Workspace role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Provider</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF1EE]">
            {data.items.map((row) => (
              <tr key={row.id} className="align-top transition-colors hover:bg-[#FAFBFB]">
                <td className="px-4 py-3.5">
                  <p className="font-semibold text-[#0C241B]">{row.full_name || "—"}</p>
                  <p className="mt-0.5 text-xs text-[#566B60]">{row.email}</p>
                  {rowNotice?.id === row.id ? (
                    <p
                      role="status"
                      className={`mt-1.5 text-xs font-medium ${
                        rowNotice.text.startsWith("Saved") ? "text-[#1B4332]" : "text-[#B84E10]"
                      }`}
                    >
                      {rowNotice.text}
                    </p>
                  ) : null}
                </td>
                <td className="px-4 py-3.5">
                  <label className="sr-only" htmlFor={`role-${row.id}`}>
                    Role for {row.email}
                  </label>
                  <select
                    id={`role-${row.id}`}
                    value={row.role}
                    disabled={pendingId === row.id}
                    onChange={(event) =>
                      void applyUpdate(row, { role: event.target.value as UserRole })
                    }
                    className="min-h-10 rounded-[8px] border border-[#D4DDD7] bg-white px-3 text-xs font-semibold text-[#0C241B] focus:border-[#B84E10] focus:outline-none disabled:opacity-60"
                  >
                    {ALL_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3.5">
                  <button
                    type="button"
                    disabled={pendingId === row.id}
                    onClick={() => void applyUpdate(row, { is_active: !row.is_active })}
                    className={`min-h-9 rounded-[8px] border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      row.is_active
                        ? "border-[#C2DACB] bg-[#E8F3EC] text-[#143628] hover:border-[#1B4332]"
                        : "border-[#F0C29E] bg-[#FFF2E8] text-[#9E3F0B] hover:border-[#B84E10]"
                    }`}
                  >
                    {row.is_active ? "Active — deactivate" : "Deactivated — reactivate"}
                  </button>
                </td>
                <td className="px-4 py-3.5 text-xs text-[#566B60]">{row.auth_provider}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-3 text-xs text-[#566B60]">
        <span>
          Page {data.page} of {totalPages} ({data.total} account{data.total === 1 ? "" : "s"})
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={data.page <= 1 || state.status === "loading"}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            className="min-h-9 rounded-[8px] border border-[#DCE3DF] bg-white px-3.5 font-semibold text-[#0C241B] disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={data.page >= totalPages || state.status === "loading"}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            className="min-h-9 rounded-[8px] border border-[#DCE3DF] bg-white px-3.5 font-semibold text-[#0C241B] disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

function Header() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E4] pb-4">
      <div>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-[#0C241B]">
          <Users className="h-6 w-6 text-[#B84E10]" aria-hidden="true" />
          People <span className="text-[#1B4332]">&amp; roles</span>
        </h1>
        <p className="mt-1 text-sm text-[#566B60]">
          Assign staff roles and manage account access. Changes take effect on the member's next request.
        </p>
      </div>
    </div>
  );
}
