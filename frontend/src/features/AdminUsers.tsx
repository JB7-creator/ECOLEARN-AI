import { useCallback, useEffect, useState } from "react";
import { Activity, Cpu, RefreshCw, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import {
  ApiError,
  fetchAdminUsers,
  updateUserAccess,
  type AdminUserRow,
  type AdminUsersPage,
  type UserRole,
} from "../api/client";
import {
  fetchAIStatus,
  fetchAIUsageAdmin,
  fetchAuditLogs,
  type AIStatusSummary,
  type AIUsagePage,
  type AuditLogsPage,
} from "../api/reports";
import { ROLE_LABELS } from "../auth/AuthContext";
import { EmptyDataState, StatusPill } from "../components/ui";

type AdminTab = "users" | "audit" | "ai";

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
  const [tab, setTab] = useState<AdminTab>("users");

  // Users tab state
  const [state, setState] = useState<{
    status: "loading" | "error" | "ready";
    data: AdminUsersPage | null;
    errorMessage: string | null;
    errorStatus: number | null;
  }>({ status: "loading", data: null, errorMessage: null, errorStatus: null });
  const [page, setPage] = useState(1);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [reasonById, setReasonById] = useState<Record<string, string>>({});
  const [rowNotice, setRowNotice] = useState<{ id: string; text: string } | null>(null);

  // Audit logs state
  const [audit, setAudit] = useState<AuditLogsPage | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditPage, setAuditPage] = useState(1);

  // AI diagnostics state
  const [aiStatus, setAiStatus] = useState<AIStatusSummary | null>(null);
  const [aiUsage, setAiUsage] = useState<AIUsagePage | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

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

  const loadAudit = useCallback(
    async (targetPage: number) => {
      setAuditLoading(true);
      setAuditError(null);
      try {
        const res = await fetchAuditLogs(token, targetPage, 30);
        setAudit(res);
      } catch (err) {
        setAuditError(err instanceof Error ? err.message : "Could not load audit logs.");
      } finally {
        setAuditLoading(false);
      }
    },
    [token]
  );

  const loadAI = useCallback(async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const [statusRes, usageRes] = await Promise.all([
        fetchAIStatus(token),
        fetchAIUsageAdmin(token, 1, 25),
      ]);
      setAiStatus(statusRes);
      setAiUsage(usageRes);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Could not load AI diagnostics.");
    } finally {
      setAiLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  useEffect(() => {
    if (tab === "audit") void loadAudit(auditPage);
  }, [tab, auditPage, loadAudit]);

  useEffect(() => {
    if (tab === "ai") void loadAI();
  }, [tab, loadAI]);

  const applyUpdate = async (user: AdminUserRow, update: { role?: UserRole; is_active?: boolean }) => {
    setPendingId(user.id);
    setRowNotice(null);
    try {
      const reason = reasonById[user.id]?.trim() || undefined;
      const updated = await updateUserAccess(token, user.id, { ...update, reason });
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
      setReasonById((prev) => ({ ...prev, [user.id]: "" }));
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E4] pb-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-[#0C241B]">
            <Users className="h-6 w-6 text-[#B84E10]" aria-hidden="true" />
            Admin <span className="text-[#1B4332]">hub</span>
          </h1>
          <p className="mt-1 text-sm text-[#566B60]">
            Manage campus accounts, inspect the immutable audit log, and monitor AI provider readiness.
          </p>
        </div>
      </div>

      <div role="tablist" aria-label="Administration sections" className="flex flex-wrap gap-2">
        {[
          { key: "users" as const, label: "People & roles", icon: Users },
          { key: "audit" as const, label: "Audit log", icon: ShieldCheck },
          { key: "ai" as const, label: "AI diagnostics", icon: Cpu },
        ].map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors ${
                active
                  ? "bg-[#B84E10] text-white shadow-sm"
                  : "border border-[#DCE3DF] bg-white text-[#344A3F] hover:border-[#B84E10]/50"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {tab === "users" ? (
        state.status === "loading" && !state.data ? (
          <div aria-hidden="true" className="eco-card h-64 animate-pulse bg-[#EFF3F0]" />
        ) : state.status === "error" ? (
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
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-[8px] bg-[#B84E10] px-4 text-sm font-semibold text-white hover:bg-[#9E3F0B]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : !state.data || state.data.items.length === 0 ? (
          <EmptyDataState
            title="No accounts provisioned yet"
            description="Accounts appear here after users register and sign in."
          />
        ) : (
          <div className="space-y-4">
            <div className="eco-card overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8E4] bg-[#F7F9F8] text-xs font-semibold text-[#52645A]">
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Workspace role</th>
                    <th className="px-4 py-3">Audit reason (optional)</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {state.data.items.map((row) => (
                    <tr key={row.id} className="align-top hover:bg-[#FAFBFB]">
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
                        <select
                          aria-label={`Role for ${row.email}`}
                          value={row.role}
                          disabled={pendingId === row.id}
                          onChange={(e) => void applyUpdate(row, { role: e.target.value as UserRole })}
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
                        <input
                          type="text"
                          value={reasonById[row.id] || ""}
                          onChange={(e) =>
                            setReasonById((prev) => ({ ...prev, [row.id]: e.target.value }))
                          }
                          placeholder="Why changing role/access?"
                          className="min-h-10 w-52 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs text-[#0C241B]"
                        />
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-3 text-xs text-[#566B60]">
              <span>
                Page {state.data.page} of {Math.max(1, Math.ceil(state.data.total / state.data.page_size))} ({state.data.total} accounts)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={state.data.page <= 1}
                  onClick={() => setPage((c) => Math.max(1, c - 1))}
                  className="min-h-9 rounded-[8px] border border-[#DCE3DF] bg-white px-3.5 font-semibold text-[#0C241B] disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={state.data.page >= Math.ceil(state.data.total / state.data.page_size)}
                  onClick={() => setPage((c) => c + 1)}
                  className="min-h-9 rounded-[8px] border border-[#DCE3DF] bg-white px-3.5 font-semibold text-[#0C241B] disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )
      ) : null}

      {tab === "audit" ? (
        <section className="eco-card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#0C241B]">
              Append-only audit trail
            </h2>
            <button
              type="button"
              onClick={() => void loadAudit(auditPage)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
          {auditError ? (
            <p role="alert" className="text-xs text-[#9E3F0B]">{auditError}</p>
          ) : !audit || audit.items.length === 0 ? (
            <p className="text-sm text-[#566B60]">{auditLoading ? "Loading audit log…" : "No audit entries yet."}</p>
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8E4] text-[#52645A]">
                      <th className="py-2 pr-3 font-semibold">Timestamp</th>
                      <th className="py-2 pr-3 font-semibold">Action</th>
                      <th className="py-2 pr-3 font-semibold">Entity</th>
                      <th className="py-2 font-semibold">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EE]">
                    {audit.items.map((item) => (
                      <tr key={item.id} className="align-top">
                        <td className="py-2.5 pr-3 text-[#566B60] whitespace-nowrap">
                          {new Date(item.created_at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
                        </td>
                        <td className="py-2.5 pr-3">
                          <code className="rounded bg-[#EDF3EF] px-1.5 py-0.5 font-medium text-[#1B4332]">
                            {item.action}
                          </code>
                        </td>
                        <td className="py-2.5 pr-3 text-[#344A3F]">
                          {item.entity_type} {item.entity_id ? `(${item.entity_id.slice(0, 12)})` : ""}
                        </td>
                        <td className="py-2.5 text-[#566B60]">
                          {item.after ? JSON.stringify(item.after).slice(0, 140) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between text-xs text-[#566B60]">
                <span>Page {audit.page} · {audit.total} total events</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                    className="min-h-8 rounded-[7px] border border-[#DCE3DF] bg-white px-3 font-semibold disabled:opacity-50"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={audit.page * audit.page_size >= audit.total}
                    onClick={() => setAuditPage((p) => p + 1)}
                    className="min-h-8 rounded-[7px] border border-[#DCE3DF] bg-white px-3 font-semibold disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {tab === "ai" ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#0C241B]">
              AI Gateway readiness &amp; usage
            </h2>
            <button
              type="button"
              onClick={() => void loadAI()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
          {aiError ? <p role="alert" className="text-xs text-[#9E3F0B]">{aiError}</p> : null}
          {aiStatus ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(aiStatus.providers).map(([name, info]) => (
                <article key={name} className="eco-card p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold capitalize text-[#0C241B]">
                      {name}
                    </span>
                    <StatusPill
                      tone={info.circuit_open ? "burnt" : info.configured ? "forest" : "muted"}
                      label={info.circuit_open ? "Circuit open" : info.configured ? "Ready" : "Not configured"}
                    />
                  </div>
                  <p className="mt-2 text-xs text-[#566B60]">
                    {info.prototype_only ? "Prototype-only tier" : "Production route enabled"}
                  </p>
                </article>
              ))}
            </div>
          ) : null}
          {aiUsage ? (
            <section className="eco-card overflow-x-auto p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0C241B]">
                <Activity className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                <span>Recent AI calls ({aiUsage.total})</span>
              </div>
              {aiUsage.events.length === 0 ? (
                <p className="text-sm text-[#566B60]">No AI events logged yet.</p>
              ) : (
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8E4] text-[#52645A]">
                      <th className="py-2 pr-3 font-semibold">Task</th>
                      <th className="py-2 pr-3 font-semibold">Provider / Model</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 pr-3 font-semibold">Latency</th>
                      <th className="py-2 font-semibold">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EE]">
                    {aiUsage.events.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2.5 pr-3 text-[#0C241B]">{ev.task}</td>
                        <td className="py-2.5 pr-3 text-[#566B60]">
                          {ev.provider} · {ev.model}
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusPill
                            tone={ev.status === "success" ? "forest" : "burnt"}
                            label={ev.status}
                          />
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums text-[#566B60]">
                          {ev.latency_ms !== null ? `${ev.latency_ms} ms` : "—"}
                        </td>
                        <td className="py-2.5 text-[#566B60]">{ev.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
