import { apiRequest } from "./client";

/* ------------------------------------------------------------------ */
/* Module 1: Sustainability Education & Grounded Learning Assistant    */
/* All calls are authenticated with the live Supabase access token and  */
/* go through the FastAPI backend. AI provider keys never reach the     */
/* browser — the backend AI Gateway handles provider routing.          */
/* ------------------------------------------------------------------ */

export interface Topic {
  id: string;
  slug: string;
  title: string;
  description: string;
  sdg_tags: string[];
  lesson_count: number;
  assessment_count: number;
}

export interface LessonSummary {
  id: string;
  topic_id: string;
  slug: string;
  title: string;
  source_ref: string;
  estimated_minutes: number;
  is_approved: boolean;
}

export interface LessonDetail extends LessonSummary {
  body_markdown: string;
}

export interface AssessmentSummary {
  id: string;
  topic_id: string;
  title: string;
  assessment_kind: string;
  pass_threshold_pct: number;
  question_count: number;
}

export interface AssessmentOption {
  id: string;
  label: string;
}

export interface AssessmentQuestion {
  id: string;
  prompt: string;
  options: AssessmentOption[];
}

export interface AssessmentDetail {
  id: string;
  topic_id: string;
  title: string;
  assessment_kind: string;
  pass_threshold_pct: number;
  questions: AssessmentQuestion[];
}

export interface RecommendedLesson {
  id: string;
  title: string;
}

export interface AssessmentSubmitResult {
  attempt_id: string;
  assessment_id: string;
  assessment_title: string;
  pass_threshold_pct: number;
  score_pct: number;
  correct_count: number;
  total_questions: number;
  passed: boolean;
  submitted_at: string;
  recommended_lessons: RecommendedLesson[];
}

export interface LessonCompletionResult {
  lesson_id: string;
  completed: boolean;
  completed_at: string | null;
}

export interface ProgressAttempt {
  id: string;
  assessment_id: string;
  assessment_title: string | null;
  score_pct: number;
  correct_count: number;
  total_questions: number;
  passed: boolean;
  submitted_at: string | null;
}

export interface PathwayItem {
  lesson_id: string;
  lesson_title: string | null;
  topic_id: string;
  reason_code: string;
  reason_text: string;
}

export interface StudentProgress {
  completed_lessons: number;
  completed_lesson_ids: string[];
  attempts: ProgressAttempt[];
  recommended_pathway: PathwayItem[];
}

export interface CohortProgress {
  total_attempts: number;
  learners_assessed: number;
  average_score_pct: number | null;
  pass_rate_pct: number | null;
  status: string;
  institution_scoped: boolean;
}

export interface AssistantCitation {
  lesson_id: string;
  title: string;
  source_ref: string;
}

export type AssistantMode =
  | "grounded_llm"
  | "extractive_fallback"
  | "declined_no_approved_source";

export interface AssistantResponse {
  grounded: boolean;
  mode: AssistantMode | string;
  answer: string;
  citations: AssistantCitation[];
  provider?: string;
  model?: string;
  warnings?: string[];
}

export function fetchTopics(token: string): Promise<Topic[]> {
  return apiRequest<Topic[]>("/api/education/topics", {}, token);
}

export function fetchTopicLessons(token: string, topicId: string): Promise<LessonSummary[]> {
  return apiRequest<LessonSummary[]>(
    `/api/education/topics/${encodeURIComponent(topicId)}/lessons`,
    {},
    token
  );
}

export function fetchLesson(token: string, lessonId: string): Promise<LessonDetail> {
  return apiRequest<LessonDetail>(
    `/api/education/lessons/${encodeURIComponent(lessonId)}`,
    {},
    token
  );
}

export function completeLesson(token: string, lessonId: string): Promise<LessonCompletionResult> {
  return apiRequest<LessonCompletionResult>(
    `/api/education/lessons/${encodeURIComponent(lessonId)}/complete`,
    { method: "POST" },
    token
  );
}

export function fetchTopicAssessments(
  token: string,
  topicId: string
): Promise<AssessmentSummary[]> {
  return apiRequest<AssessmentSummary[]>(
    `/api/education/topics/${encodeURIComponent(topicId)}/assessments`,
    {},
    token
  );
}

export function fetchAssessment(token: string, assessmentId: string): Promise<AssessmentDetail> {
  return apiRequest<AssessmentDetail>(
    `/api/education/assessments/${encodeURIComponent(assessmentId)}`,
    {},
    token
  );
}

export function submitAssessment(
  token: string,
  assessmentId: string,
  answers: Record<string, string>
): Promise<AssessmentSubmitResult> {
  return apiRequest<AssessmentSubmitResult>(
    `/api/education/assessments/${encodeURIComponent(assessmentId)}/submit`,
    { method: "POST", body: JSON.stringify({ answers }) },
    token
  );
}

export function fetchProgress(token: string): Promise<StudentProgress> {
  return apiRequest<StudentProgress>("/api/education/progress", {}, token);
}

export function fetchCohortProgress(token: string): Promise<CohortProgress> {
  return apiRequest<CohortProgress>("/api/education/cohort-progress", {}, token);
}

/** Ask the backend grounded learning assistant. The backend AI Gateway routes
 *  through configured providers and always returns either a citation-verified
 *  answer, an extractive fallback, or an explicit decline. `signal` lets the UI
 *  abort a slow request without leaving a fabricated answer behind. */
export function askAssistant(
  token: string,
  question: string,
  signal?: AbortSignal
): Promise<AssistantResponse> {
  return apiRequest<AssistantResponse>(
    "/api/education/assistant",
    { method: "POST", body: JSON.stringify({ question }), signal },
    token
  );
}
