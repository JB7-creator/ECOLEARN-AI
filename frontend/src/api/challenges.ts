import { apiRequest, type UserRole } from "./client";

export type ChallengeDomain = "education" | "waste" | "resources" | "campaign";
export type VerificationStatus = "self_reported" | "verified" | "rejected";

export interface Challenge {
  id: string;
  title: string;
  description: string;
  domain: ChallengeDomain;
  points_reward: number;
  allowed_verifier_roles: UserRole[];
}

export interface ChallengeCreatePayload {
  title: string;
  description: string;
  domain: ChallengeDomain;
  points_reward: number;
  allowed_verifier_roles: UserRole[];
}

export interface ChallengeSubmission {
  id: string;
  challenge_id: string;
  user_id?: string;
  display_name?: string;
  verification_status: VerificationStatus;
  summary_note: string;
  verification_note?: string | null;
  evidence_storage_key?: string | null;
  evidence_url?: string | null;
  points_awarded?: number;
  verified_at?: string | null;
  created_at: string;
}

export interface EvidenceUploadResponse {
  evidence_storage_backend: string;
  evidence_storage_key: string;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  display_name: string;
  verified_points: number;
}

export interface BadgeItem {
  id: string;
  code: string;
  title: string;
  description: string;
  min_points: number;
  earned: boolean;
  awarded_at: string | null;
  progress_pct: number;
  current_points: number;
}

export interface BadgesResponse {
  total_points: number;
  items: BadgeItem[];
}

export interface PointLedgerItem {
  id: string;
  source_type: string;
  award_kind: "staff_verified" | "quiz_pass" | string;
  label: string;
  points: number;
  created_at: string | null;
}

export interface PointLedgerResponse {
  total_points: number;
  challenge_points: number;
  quiz_points: number;
  items: PointLedgerItem[];
}

export interface CertificateItem {
  id: string;
  title: string;
  verification_code: string;
  issued_at: string | null;
}

export interface StandingResponse {
  rank: number | null;
  total_participants: number;
  total_points: number;
  challenge_points: number;
  quiz_points: number;
  badge_count: number;
  certificate_count: number;
}

export function fetchChallenges(token: string): Promise<Challenge[]> {
  return apiRequest<Challenge[]>("/api/challenges", {}, token);
}

export function createChallenge(
  token: string,
  payload: ChallengeCreatePayload
): Promise<{ id: string; title: string; points_reward: number }> {
  return apiRequest(
    "/api/challenges",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    token
  );
}

export function uploadChallengeEvidence(
  token: string,
  file: File
): Promise<EvidenceUploadResponse> {
  const form = new FormData();
  form.append("file", file);
  return apiRequest<EvidenceUploadResponse>(
    "/api/challenges/evidence",
    { method: "POST", body: form },
    token
  );
}

export function submitChallengeParticipation(
  token: string,
  challengeId: string,
  summaryNote: string,
  evidence?: { backend: string; key: string } | null
): Promise<{ id: string; verification_status: VerificationStatus; points_awarded: number }> {
  return apiRequest(
    `/api/challenges/${encodeURIComponent(challengeId)}/submit`,
    {
      method: "POST",
      body: JSON.stringify({
        summary_note: summaryNote,
        evidence_storage_backend: evidence?.backend ?? null,
        evidence_storage_key: evidence?.key ?? null,
      }),
    },
    token
  );
}

export function fetchMySubmissions(token: string): Promise<ChallengeSubmission[]> {
  return apiRequest<ChallengeSubmission[]>("/api/challenges/submissions/mine", {}, token);
}

export function fetchVerificationQueue(
  token: string,
  statusFilter: VerificationStatus = "self_reported"
): Promise<ChallengeSubmission[]> {
  return apiRequest<ChallengeSubmission[]>(
    `/api/challenges/submissions?status=${encodeURIComponent(statusFilter)}`,
    {},
    token
  );
}

export function verifyChallengeSubmission(
  token: string,
  submissionId: string,
  decision: "verified" | "rejected",
  verificationNote: string
): Promise<{ id: string; verification_status: VerificationStatus; points_awarded: number }> {
  return apiRequest(
    `/api/challenges/submissions/${encodeURIComponent(submissionId)}/verify`,
    {
      method: "POST",
      body: JSON.stringify({ decision, verification_note: verificationNote }),
    },
    token
  );
}

export function fetchLeaderboard(token: string): Promise<LeaderboardEntry[]> {
  return apiRequest<LeaderboardEntry[]>("/api/challenges/leaderboard", {}, token);
}

export function fetchBadges(token: string): Promise<BadgesResponse> {
  return apiRequest<BadgesResponse>("/api/challenges/badges", {}, token);
}

export function fetchMyPointLedger(token: string): Promise<PointLedgerResponse> {
  return apiRequest<PointLedgerResponse>("/api/challenges/points/ledger/mine", {}, token);
}

export function fetchMyCertificates(token: string): Promise<CertificateItem[]> {
  return apiRequest<CertificateItem[]>("/api/challenges/certificates/mine", {}, token);
}

export function fetchMyStanding(token: string): Promise<StandingResponse> {
  return apiRequest<StandingResponse>("/api/challenges/standing/me", {}, token);
}
