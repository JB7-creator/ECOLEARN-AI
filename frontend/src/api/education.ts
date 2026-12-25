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
  /** Language-aware fields (additive, Slice 2 contract). */
  available_languages?: string[];
  language?: string;
  /** "translation" = approved translation served; "master_fallback" = the
   *  approved English master row served for the requested language. */
  language_source?: "translation" | "master_fallback" | string;
  translation_is_approved?: boolean | null;
  content_blocks?: LessonBlockData[];
  /** ADMIN-only approval-screen preview. Never sent for students. */
  unapproved_translation_preview?: {
    language_code: string;
    title: string;
    learning_objective: string;
    body_markdown: string;
    content_blocks: LessonBlockData[];
    source_url: string;
    source_citation: string;
    rejection_note: string | null;
    version: number;
    updated_at: string | null;
  };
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
  points_awarded?: number;
  newly_earned_badges?: string[];
  newly_issued_certificates?: string[];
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

/** Language-aware lesson fetch. `language` must be "en" | "sw"; an unapproved
 *  or missing translation falls back to the approved English master server-side
 *  (`language_source: "master_fallback"` tells the UI to label it honestly). */
export function fetchLesson(
  token: string,
  lessonId: string,
  language: "en" | "sw" = "en"
): Promise<LessonDetail> {
  return apiRequest<LessonDetail>(
    `/api/education/lessons/${encodeURIComponent(lessonId)}?language=${language}`,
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

/* ------------------------------------------------------------------ */
/* Lesson content blocks (mirrors backend/app/modules/education/schemas.py)  */
/* One strict vocabulary validates seed files, studio drafts and edits;  */
/* the union is discriminated on `type`. Structured JSON blocks render   */
/* through typed React components ONLY — never HTML injection.          */
/* ------------------------------------------------------------------ */

export interface ScenarioOptionData {
  id: string;
  label: string;
  feedback: string;
}

export interface ScenarioDecisionBlockData {
  type: "scenario_decision";
  situation: string;
  options: ScenarioOptionData[];
  best_option_id: string;
  teaching_note: string;
}

export interface ExplanationCardBlockData {
  type: "explanation_card";
  heading: string;
  body: string;
}

export interface VisualCardBlockData {
  type: "visual_card";
  heading: string;
  stat: string;
  stat_label: string;
  body: string;
  source: string;
}

export interface TypedLabelData {
  id: string;
  label: string;
}

export interface SortItemData {
  id: string;
  label: string;
  correct_category_id: string;
  explanation: string;
}

export interface DragSortBlockData {
  type: "drag_sort";
  instruction: string;
  categories: TypedLabelData[];
  items: SortItemData[];
}

export interface PredictRevealBlockData {
  type: "predict_reveal";
  prompt: string;
  reveal: string;
  explanation: string;
}

export interface CalcInputData {
  key: string;
  label: string;
  unit: string;
  default: number;
}

export interface CalculationBlockData {
  type: "calculation";
  title: string;
  formula_kind: "electricity_co2e" | "waste_diverted_pct";
  inputs: CalcInputData[];
  /** Backend-provided note. Always displayed with results: educational
   *  estimate, never an official statistic. */
  note: string;
}

export interface QuizOptionData {
  label: string;
  is_correct: boolean;
}

export interface QuizQuestionData {
  prompt: string;
  explanation: string;
  options: QuizOptionData[];
}

/** Embedded practice quiz. `practice` is always true; results NEVER write to
 *  assessment_attempts — server-graded assessments remain the official record. */
export interface QuizBlockData {
  type: "quiz";
  title: string;
  practice: true;
  questions: QuizQuestionData[];
}

export interface MisconceptionCheckBlockData {
  type: "misconception_check";
  claim: string;
  correction: string;
}

export interface ReflectionBlockData {
  type: "reflection";
  prompt: string;
}

export interface MissionLinkBlockData {
  type: "mission_link";
  title: string;
  description: string;
  challenge_domain: "education" | "waste" | "resources" | "campaign";
}

export type LessonBlockData =
  | ScenarioDecisionBlockData
  | ExplanationCardBlockData
  | VisualCardBlockData
  | DragSortBlockData
  | PredictRevealBlockData
  | CalculationBlockData
  | QuizBlockData
  | MisconceptionCheckBlockData
  | ReflectionBlockData
  | MissionLinkBlockData;

/* ------------------------------------------------------------------ */
/* In-lesson tutor actions (POST /api/education/assistant)              */
/* ------------------------------------------------------------------ */

export type TutorAction = "ask" | "explain_simply" | "hint" | "example" | "quiz_me" | "swahili";

export interface TutorQueryPayload {
  question: string;
  action: TutorAction;
  lesson_id?: string | null;
}

/** Tutor action anchored to a lesson. Same response contract as askAssistant
 *  (grounded / extractive fallback / explicit decline). Rate-limited requests
 *  reject with ApiError status 429 — callers render the dedicated limit state. */
export function askTutor(
  token: string,
  payload: TutorQueryPayload,
  signal?: AbortSignal
): Promise<AssistantResponse> {
  return apiRequest<AssistantResponse>(
    "/api/education/assistant",
    { method: "POST", body: JSON.stringify(payload), signal },
    token
  );
}

/* ------------------------------------------------------------------ */
/* Personal coach (deterministic — NO AI, no quota, owner-scoped)       */
/* ------------------------------------------------------------------ */

export interface CoachRecommendation {
  priority: number;
  kind: "review_quiz" | "start_lesson" | string;
  assessment_id?: string;
  lesson_id?: string;
  topic_id?: string;
  title: string;
  reason_code: string;
  reason_text: string;
  evidence?: Record<string, unknown>;
  /** Concrete evidence (scores, dates) computed server-side in code. */
  basis?: Record<string, unknown>;
}

export interface CoachNextResponse {
  status: "ok" | "no_recommendation" | string;
  recommendation: CoachRecommendation | null;
}

export function fetchCoachNext(token: string): Promise<CoachNextResponse> {
  return apiRequest<CoachNextResponse>("/api/education/coach/next", {}, token);
}

export function fetchCoachReviews(token: string): Promise<CoachRecommendation[]> {
  return apiRequest<CoachRecommendation[]>("/api/education/coach/reviews", {}, token);
}

/* ------------------------------------------------------------------ */
/* Lesson Studio (/api/education/studio)                                */
/* Educators create/edit/submit their own drafts; ADMIN makes per-      */
/* language approve/reject/skip decisions (no-self-approval preserved). */
/* ------------------------------------------------------------------ */

export type StudioDecision = "approve" | "reject" | "skip";

export type StudioDraftStatus = "draft" | "in_review" | "approved" | "rejected" | string;
export type StudioLanguageStatus = "draft" | "approved" | "rejected" | string;

/** Per-language lesson content as stored on a draft (strict backend schema). */
export interface LanguageLessonContentData {
  title: string;
  learning_objective: string;
  body_markdown: string;
  source_url: string;
  source_citation: string;
  content_blocks: LessonBlockData[];
  assessment_questions: {
    prompt: string;
    explanation: string;
    options: QuizOptionData[];
  }[];
  misconception_check: {
    claim: string;
    verdict: "myth" | "partly_true" | "true";
    correction: string;
  };
  reflection_prompt: string;
}

export interface StudioDraftSummary {
  id: string;
  title: string;
  topic_id: string;
  topic_title: string | null;
  status: StudioDraftStatus;
  en_status: StudioLanguageStatus;
  sw_status: StudioLanguageStatus;
  created_at: string | null;
}

export interface StudioDraftDetail extends StudioDraftSummary {
  updated_at: string | null;
  created_by: string | null;
  source_material: string;
  source_url: string;
  notes: string;
  /** Full AI generation dump kept for source inspection (provider/model/warnings). */
  ai_generation_json: Record<string, unknown> | null;
  en_content: LanguageLessonContentData | null;
  sw_content: LanguageLessonContentData | null;
  admin_note: string | null;
  published_lesson_id: string | null;
  published_assessment_id: string | null;
}

export interface StudioDraftCreatePayload {
  topic_id: string;
  title: string;
  /** Minimum 80 characters — enforced server-side. */
  source_material: string;
  source_url: string;
  notes: string;
}

export interface StudioDraftUpdatePayload {
  title?: string;
  en_content?: LanguageLessonContentData;
  sw_content?: LanguageLessonContentData;
}

export interface StudioDecisionPayload {
  en_decision: StudioDecision;
  sw_decision: StudioDecision;
  note: string;
}

export function createStudioDraft(
  token: string,
  payload: StudioDraftCreatePayload
): Promise<StudioDraftSummary> {
  return apiRequest<StudioDraftSummary>(
    "/api/education/studio/drafts",
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export function fetchStudioDrafts(
  token: string,
  statusFilter?: StudioDraftStatus
): Promise<StudioDraftSummary[]> {
  const query = statusFilter ? `?status_filter=${encodeURIComponent(statusFilter)}` : "";
  return apiRequest<StudioDraftSummary[]>(`/api/education/studio/drafts${query}`, {}, token);
}

export function fetchStudioDraft(token: string, draftId: string): Promise<StudioDraftDetail> {
  return apiRequest<StudioDraftDetail>(
    `/api/education/studio/drafts/${encodeURIComponent(draftId)}`,
    {},
    token
  );
}

export function updateStudioDraft(
  token: string,
  draftId: string,
  payload: StudioDraftUpdatePayload
): Promise<StudioDraftDetail> {
  return apiRequest<StudioDraftDetail>(
    `/api/education/studio/drafts/${encodeURIComponent(draftId)}`,
    { method: "PATCH", body: JSON.stringify(payload) },
    token
  );
}

export function submitStudioDraft(token: string, draftId: string): Promise<StudioDraftDetail> {
  return apiRequest<StudioDraftDetail>(
    `/api/education/studio/drafts/${encodeURIComponent(draftId)}/submit`,
    { method: "POST" },
    token
  );
}

/** ADMIN-only per-language review decision. Approvals materialize the published
 *  lesson/translation (+ assessment); the response carries their ids. */
export function decideStudioDraft(
  token: string,
  draftId: string,
  payload: StudioDecisionPayload
): Promise<StudioDraftDetail> {
  return apiRequest<StudioDraftDetail>(
    `/api/education/studio/drafts/${encodeURIComponent(draftId)}/decision`,
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}
