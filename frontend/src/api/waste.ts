import { apiRequest } from "./client";

export interface DisposalRule {
  category_key: string;
  display_name: string;
  bin_label: string;
  bin_color_hint: string;
  instructions: string;
  collector_note: string;
  recyclable: boolean;
  requires_special_handling: boolean;
}

export interface AdvisorySecondOpinion {
  label: string;
  provider: string;
  model: string;
  suggestion: Record<string, unknown>;
  warnings: string[];
}

export interface ClassificationDisposalRule {
  display_name: string;
  bin_label: string;
  instructions: string;
  collector_note: string;
  recyclable: boolean;
  requires_special_handling: boolean;
}

export interface ClassificationResult {
  id: string;
  category_key: string;
  confidence: number;
  top2_margin: number;
  needs_human_review: boolean;
  model_version: string;
  probabilities: Record<string, number>;
  advisory_second_opinion: AdvisorySecondOpinion | null;
  disposal_rule: ClassificationDisposalRule | null;
  honesty_note: string;
  created_at: string;
}

export interface ClassificationHistoryItem {
  id: string;
  category_key: string;
  confidence: number;
  top2_margin: number;
  needs_human_review: boolean;
  model_version: string;
  advisory_second_opinion: AdvisorySecondOpinion | null;
  created_at: string;
}

export interface CollectionCreatePayload {
  building_id?: string | null;
  category_key: string;
  weight_kg: number;
  source_type?: string;
  notes?: string;
}

export interface CollectionResult {
  id: string;
  category_key: string;
  weight_kg: number;
}

export interface RecoveryCreatePayload {
  collection_id?: string | null;
  category_key: string;
  weight_kg: number;
  recovery_partner: string;
  evidence_storage_backend?: string | null;
  evidence_storage_key?: string | null;
  mark_verified?: boolean;
  source_type?: string;
}

export interface RecoveryResult {
  id: string;
  category_key: string;
  weight_kg: number;
  verified: boolean;
}

export interface RecoveryHistoryItem {
  id: string;
  category_key: string;
  weight_kg: number;
  recovery_partner: string;
  verified: boolean;
  source_type: string;
  recovered_at: string;
}

export function fetchDisposalRules(token: string): Promise<DisposalRule[]> {
  return apiRequest<DisposalRule[]>("/api/waste/rules", {}, token);
}

export function fetchClassificationHistory(token: string): Promise<ClassificationHistoryItem[]> {
  return apiRequest<ClassificationHistoryItem[]>("/api/waste/classifications", {}, token);
}

/** Upload one image for advisory classification. HTTP 503 means the trained
 *  model artifact is unavailable; callers must show that honestly. */
export function classifyWasteImage(token: string, file: File): Promise<ClassificationResult> {
  const form = new FormData();
  form.append("file", file);
  return apiRequest<ClassificationResult>(
    "/api/waste/classify",
    { method: "POST", body: form },
    token
  );
}

export function createWasteCollection(
  token: string,
  payload: CollectionCreatePayload
): Promise<CollectionResult> {
  return apiRequest<CollectionResult>(
    "/api/waste/collections",
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export function createWasteRecovery(
  token: string,
  payload: RecoveryCreatePayload
): Promise<RecoveryResult> {
  return apiRequest<RecoveryResult>(
    "/api/waste/recovery",
    { method: "POST", body: JSON.stringify(payload) },
    token
  );
}

export function fetchWasteRecovery(token: string): Promise<RecoveryHistoryItem[]> {
  return apiRequest<RecoveryHistoryItem[]>("/api/waste/recovery", {}, token);
}
