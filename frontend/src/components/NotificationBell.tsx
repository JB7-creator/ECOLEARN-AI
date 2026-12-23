import { Bell, CheckCheck, ExternalLink, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "../api/student";
import { useAuth } from "../auth/AuthContext";

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function NotificationBell({
  onNavigate,
}: {
  onNavigate?: (view: "challenges" | "education" | "waste" | "carbon") => void;
}) {
  const { user } = useAuth();
  const token = user && !user.previewOnly ? user.token : null;
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(async () => {
    if (!token) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await fetchUnreadCount(token);
      setUnreadCount(res.unread_count);
    } catch {
      // Keep last known count silently when background polling fails.
    }
  }, [token]);

  const loadList = useCallback(async () => {
    if (!token) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchNotifications(token, { limit: 25 });
      setItems(res.items);
      setUnreadCount(res.unread_count);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refreshCount();
    if (!token) return;
    const onFocus = () => {
      void refreshCount();
    };
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(() => {
      void refreshCount();
    }, 60_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
    };
  }, [token, refreshCount]);

  useEffect(() => {
    if (open && token) {
      void loadList();
    }
  }, [open, token, loadList]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onClickOutside = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  const handleMarkOne = async (item: NotificationItem) => {
    if (!token || item.read_at) return;
    setBusyId(item.id);
    try {
      const res = await markNotificationRead(token, item.id);
      setItems((prev) => prev.map((n) => (n.id === item.id ? res.item : n)));
      setUnreadCount(res.unread_count);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark notification read.");
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAll = async () => {
    if (!token || unreadCount === 0) return;
    setBusyId("all");
    try {
      await markAllNotificationsRead(token);
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: nowIso })));
      setUnreadCount(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark all notifications read.");
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenItem = async (item: NotificationItem) => {
    if (!item.read_at && token) {
      await handleMarkOne(item);
    }
    if (onNavigate) {
      if (item.related_resource_type === "challenge_submission") {
        onNavigate("challenges");
      } else if (item.related_resource_type === "lesson") {
        onNavigate("education");
      } else if (item.related_resource_type === "waste_classification") {
        onNavigate("waste");
      }
    }
    setOpen(false);
  };

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[#DFE6E1] bg-white text-[#344A3F] transition-colors hover:border-[#B84E10] hover:text-[#B84E10]"
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#B84E10] px-1 text-[10px] font-bold text-white tabular-nums">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Notification centre"
          className="view-enter absolute right-0 top-12 z-50 w-[min(92vw,370px)] overflow-hidden rounded-[14px] border border-[#DFE6E1] bg-white shadow-[0_18px_46px_-16px_rgba(12,36,27,0.28)]"
        >
          <div className="flex items-center justify-between border-b border-[#EDF1EE] px-4 py-3">
            <div>
              <h2 className="font-display text-sm font-bold text-[#0C241B]">Notifications</h2>
              <p className="text-[11px] text-[#566B60]">
                {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {token && unreadCount > 0 ? (
                <button
                  type="button"
                  disabled={busyId === "all"}
                  onClick={() => void handleMarkAll()}
                  className="inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] font-semibold text-[#1B4332] hover:bg-[#E8F3EC] disabled:opacity-50"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark all read
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
                className="rounded-[6px] p-1 text-[#566B60] hover:bg-[#F2F6F3] hover:text-[#0C241B]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto">
            {!token ? (
              <div className="px-4 py-6 text-center text-xs leading-5 text-[#566B60]">
                Sign in with your EcoLearn account to receive real notifications when challenge submissions are verified or reviewed.
              </div>
            ) : loading ? (
              <div role="status" className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-[#566B60]">
                <Loader2 className="h-4 w-4 animate-spin text-[#B84E10]" aria-hidden="true" />
                Loading notifications…
              </div>
            ) : error ? (
              <div role="alert" className="px-4 py-5 text-xs text-[#9E3F0B]">
                {error}
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm font-semibold text-[#0C241B]">No notifications yet</p>
                <p className="mt-1 text-xs leading-5 text-[#566B60]">
                  Updates appear here when authorized staff verify or review your challenge submissions.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#EDF1EE]">
                {items.map((item) => {
                  const isUnread = !item.read_at;
                  return (
                    <li
                      key={item.id}
                      className={`px-4 py-3.5 transition-colors ${
                        isUnread ? "bg-[#FFF8F2]" : "bg-white hover:bg-[#FAFBFB]"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            isUnread ? "bg-[#B84E10]" : "bg-transparent"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="text-xs font-semibold text-[#0C241B]">{item.title}</p>
                            <span className="shrink-0 text-[10px] text-[#687C71]">
                              {formatRelativeTime(item.created_at)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-5 text-[#52645A]">{item.message}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                            {item.related_resource_type === "challenge_submission" && onNavigate ? (
                              <button
                                type="button"
                                onClick={() => void handleOpenItem(item)}
                                className="inline-flex items-center gap-1 font-semibold text-[#1B4332] hover:text-[#B84E10]"
                              >
                                View challenge
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </button>
                            ) : null}
                            {isUnread ? (
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void handleMarkOne(item)}
                                className="font-semibold text-[#B84E10] hover:underline disabled:opacity-50"
                              >
                                {busyId === item.id ? "Saving…" : "Mark as read"}
                              </button>
                            ) : (
                              <span className="text-[#7A8D82]">Read</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
