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

/** ADMIN-only user and role management. Role changes go through
 *  PATCH /api/admin/users/{id}, which is verified, DB-authoritative and
 *  audit-logged server-side — the client can only request changes. */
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
      if (update.is_active !== undefined) parts.push(updated.is_active ? "account activated" : "account deactivated");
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
        <div aria-hidden="true" className="h-64 animate-pulse rounded-[8px] border border-[#2B624A] bg-[#143628]" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="space-y-6">
        <Header />
        <div role="alert" className="rounded-[8px] border border-[#E5884A] bg-[#29170E] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldAlert className="h-4 w-4 text-[#E87A33]" />
            <span>{state.errorStatus === 403 ? "Administrator access required" : "The directory could not be loaded"}</span>
          </div>
          <p className="mt-2 break-words text-sm text-[#FFCAA5]">{state.errorMessage}</p>
          <button
            type="button"
            onClick={() => void load(page)}
            className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-[6px] border border-[#E5884A] bg-[#B84E10] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#CF5E18]"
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
    <div className="space-y-6">
      <Header />

      <p className="text-xs leading-5 text-[#B7CBC0]">
        Every change is written to the append-only audit log with your identity. New sign-ups always
        arrive as Students — elevate deliberately, and deactivate rather than delete to preserve the
        accountability trail.
      </p>

      <div className="overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628]">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="border-b border-[#2B624A] text-xs uppercase tracking-wide text-[#B7CBC0]">
              <th className="px-4 py-3 font-medium">Member</th>
              <th className="px-4 py-3 font-medium">Workspace role</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Provider</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2B624A]/70">
            {data.items.map((row) => (
              <tr key={row.id} className="align-top">
                <td className="px-4 py-3">
                  <p className="font-semibold text-white">{row.full_name || "—"}</p>
                  <p className="mt-0.5 text-xs text-[#B7CBC0]">{row.email}</p>
                  {rowNotice?.id === row.id ? (
                    <p
                      role="status"
                      className={`mt-1.5 text-xs font-medium ${
                        rowNotice.text.startsWith("Saved") ? "text-[#B7D6A4]" : "text-[#FFCAA5]"
                      }`}
                    >
                      {rowNotice.text}
                    </p>
                  ) : null}
                </td>
                <td className="px-4 py-3">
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
                    className="min-h-10 rounded-[6px] border border-[#6B4531] bg-[#29170E] px-2.5 text-xs font-semibold text-white focus:border-[#E87A33] focus:outline-none disabled:opacity-60"
                  >
                    {ALL_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    disabled={pendingId === row.id}
                    onClick={() => void applyUpdate(row, { is_active: !row.is_active })}
                    className={`min-h-9 rounded-[5px] border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      row.is_active
                        ? "border-[#2B624A] bg-[#1B4332] text-white hover:border-[#E5884A]"
                        : "border-[#E5884A] bg-[#B84E10] text-white hover:bg-[#CF5E18]"
                    }`}
                  >
                    {row.is_active ? "Active — deactivate" : "Deactivated — reactivate"}
                  </button>
                </td>
                <td className="px-4 py-3 text-xs text-[#B7CBC0]">{row.auth_provider}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-3 text-xs text-[#B7CBC0]">
        <span>
          Page {data.page} of {totalPages} · {data.total} account{data.total === 1 ? "" : "s"}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={data.page <= 1 || state.status === "loading"}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            className="min-h-9 rounded-[5px] border border-[#6B4531] bg-[#29170E] px-3 font-semibold text-white disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={data.page >= totalPages || state.status === "loading"}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            className="min-h-9 rounded-[5px] border border-[#6B4531] bg-[#29170E] px-3 font-semibold text-white disabled:opacity-50"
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
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
      <div>
        <h2 className="flex items-center gap-2 font-display text-2xl font-bold text-white">
          <Users className="h-6 w-6 text-[#E87A33]" aria-hidden="true" />
          People and roles
        </h2>
        <p className="mt-1 text-sm text-[#B7CBC0]">
          Assign staff roles and manage account access. Roles take effect on the member's next request.
        </p>
      </div>
    </div>
  );
}
