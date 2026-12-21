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
  verification_status: VerificationStatus;
  summary_note: string;
  created_at: string;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  display_name: string;
  verified_points: number;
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

export function submitChallengeParticipation(
  token: string,
  challengeId: string,
  summaryNote: string
): Promise<{ id: string; verification_status: VerificationStatus; points_awarded: number }> {
  return apiRequest(
    `/api/challenges/${encodeURIComponent(challengeId)}/submit`,
    {
      method: "POST",
      body: JSON.stringify({ summary_note: summaryNote }),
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
