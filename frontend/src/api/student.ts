import { apiRequest } from "./client";

/* ------------------------------------------------------------------ */
/* Student profile, persistent notifications & aggregated overview     */
/* ------------------------------------------------------------------ */

export interface ProfileResponse {
  id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
  auth_provider: string;
  institution_id: string | null;
}

export interface NotificationItem {
  id: string;
  notification_type: string;
  title: string;
  message: string;
  related_resource_type: string | null;
  related_resource_id: string | null;
  read_at: string | null;
  created_at: string | null;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unread_count: number;
}

export interface StudentTopicSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  sdg_tags: string[];
  approved_lesson_count: number;
  completed_lesson_count: number;
  estimated_minutes: number | null;
}

export interface StudentRecentActivity {
  id: string;
  kind: "lesson_completed" | "assessment_submitted" | "challenge_submission" | "waste_classification";
  title: string;
  status: string;
  target_view: "education" | "challenges" | "waste" | "carbon";
  occurred_at: string | null;
}

export interface StudentOverviewResponse {
  profile: {
    id: string;
    email: string;
    full_name: string;
    role: string;
  };
  education: {
    completed_lessons: number;
    total_approved_lessons: number;
    completion_pct: number | null;
    assessments_completed: number;
    assessments_passed: number;
    average_score_pct: number | null;
    topics: StudentTopicSummary[];
  };
  challenges: {
    active_challenges_count: number;
    submissions_total: number;
    verified_count: number;
    pending_count: number;
    rejected_count: number;
    verified_points: number;
  };
  waste: {
    classifications_count: number;
    needs_review_count: number;
    note: string;
  };
  carbon: {
    calculations_count: number;
    latest_total_kg_co2e: number | null;
    latest_period_label: string | null;
    latest_created_at: string | null;
    note: string;
  };
  notifications: {
    unread_count: number;
  };
  recent_activity: StudentRecentActivity[];
  data_sources: Record<string, string>;
}

export function fetchMyProfile(token: string): Promise<ProfileResponse> {
  return apiRequest<ProfileResponse>("/api/auth/me", {}, token);
}

export function updateMyProfile(token: string, fullName: string): Promise<ProfileResponse> {
  return apiRequest<ProfileResponse>(
    "/api/auth/me",
    {
      method: "PATCH",
      body: JSON.stringify({ full_name: fullName }),
    },
    token
  );
}

export function fetchNotifications(
  token: string,
  options: { unreadOnly?: boolean; limit?: number } = {}
): Promise<NotificationsResponse> {
  const params = new URLSearchParams();
  if (options.unreadOnly) params.set("unread_only", "true");
  if (options.limit) params.set("limit", String(options.limit));
  const query = params.toString();
  return apiRequest<NotificationsResponse>(`/api/notifications${query ? `?${query}` : ""}`, {}, token);
}

export function fetchUnreadCount(token: string): Promise<{ unread_count: number }> {
  return apiRequest<{ unread_count: number }>("/api/notifications/unread-count", {}, token);
}

export function markNotificationRead(
  token: string,
  notificationId: string
): Promise<{ item: NotificationItem; unread_count: number }> {
  return apiRequest<{ item: NotificationItem; unread_count: number }>(
    `/api/notifications/${encodeURIComponent(notificationId)}/read`,
    { method: "POST" },
    token
  );
}

export function markAllNotificationsRead(
  token: string
): Promise<{ updated_count: number; unread_count: number }> {
  return apiRequest<{ updated_count: number; unread_count: number }>(
    "/api/notifications/read-all",
    { method: "POST" },
    token
  );
}

export function fetchStudentOverview(token: string): Promise<StudentOverviewResponse> {
  return apiRequest<StudentOverviewResponse>("/api/student/overview", {}, token);
}
