import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { AlertTriangle, Camera, CheckCircle2, Recycle, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { ApiError } from "../api/client";
import {
  classifyWasteImage,
  createWasteCollection,
  createWasteRecovery,
  fetchClassificationHistory,
  fetchDisposalRules,
  fetchWasteRecovery,
  type ClassificationHistoryItem,
  type ClassificationResult,
  type CollectionResult,
  type DisposalRule,
  type RecoveryHistoryItem,
  type RecoveryResult,
} from "../api/waste";
import { StatusPill } from "../components/ui";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RECOVERY_VIEW_ROLES = new Set(["waste_staff", "management", "admin"]);
const RECORDING_ROLES = new Set(["waste_staff", "admin"]);

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function describeWasteError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 503) {
      return (
        err.message ||
        "Waste classification model artifact is not loaded. No classification was generated."
      );
    }
    if (err.status === 401) {
      return "Your session is invalid or expired. Sign in again to continue.";
    }
    if (err.status === 403) {
      return err.message || "Your role is not authorized for this action.";
    }
    if (err.status === 400 || err.status === 413) {
      return err.message || "The uploaded image was rejected by the server.";
    }
    if (err.status === 422) {
      return "The API rejected some of these inputs. Check the values and try again.";
    }
    return err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

export function WasteModule() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const canRecord = user ? RECORDING_ROLES.has(user.role) : false;
  const canViewRecovery = user ? RECOVERY_VIEW_ROLES.has(user.role) : false;

  // Disposal rules (configurable, loaded from API)
  const [rules, setRules] = useState<DisposalRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [rulesReload, setRulesReload] = useState(0);

  // Classification upload + result
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [classifying, setClassifying] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);
  const [modelUnavailable, setModelUnavailable] = useState(false);
  const [classification, setClassification] = useState<ClassificationResult | null>(null);

  // Classification history
  const [history, setHistory] = useState<ClassificationHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyReload, setHistoryReload] = useState(0);

  // Staff collection workflow
  const [collectionCategory, setCollectionCategory] = useState("");
  const [collectionWeight, setCollectionWeight] = useState("");
  const [collectionNotes, setCollectionNotes] = useState("");
  const [collectionSubmitting, setCollectionSubmitting] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [collectionSuccess, setCollectionSuccess] = useState<CollectionResult | null>(null);
  const [sessionCollections, setSessionCollections] = useState<CollectionResult[]>([]);

  // Staff recovery workflow
  const [recoveryCategory, setRecoveryCategory] = useState("");
  const [recoveryWeight, setRecoveryWeight] = useState("");
  const [recoveryPartner, setRecoveryPartner] = useState("");
  const [recoveryCollectionId, setRecoveryCollectionId] = useState("");
  const [evidenceBackend, setEvidenceBackend] = useState("");
  const [evidenceKey, setEvidenceKey] = useState("");
  const [markVerified, setMarkVerified] = useState(false);
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoverySuccess, setRecoverySuccess] = useState<RecoveryResult | null>(null);

  // Recovery history
  const [recoveryHistory, setRecoveryHistory] = useState<RecoveryHistoryItem[]>([]);
  const [recoveryHistoryLoading, setRecoveryHistoryLoading] = useState(false);
  const [recoveryHistoryError, setRecoveryHistoryError] = useState<string | null>(null);
  const [recoveryHistoryReload, setRecoveryHistoryReload] = useState(0);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!token) {
      setRules([]);
      setRulesLoading(false);
      setRulesError(null);
      return;
    }
    let cancelled = false;
    setRulesLoading(true);
    setRulesError(null);
    fetchDisposalRules(token)
      .then((rows) => {
        if (cancelled) return;
        setRules(rows);
        setCollectionCategory((current) =>
          current && rows.some((r) => r.category_key === current) ? current : rows[0]?.category_key ?? ""
        );
        setRecoveryCategory((current) =>
          current && rows.some((r) => r.category_key === current) ? current : rows[0]?.category_key ?? ""
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setRules([]);
        setRulesError(describeWasteError(err, "Could not load disposal rules."));
      })
      .finally(() => {
        if (!cancelled) setRulesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, rulesReload]);

  useEffect(() => {
    if (!token) {
      setHistory([]);
      setHistoryLoading(false);
      setHistoryError(null);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    fetchClassificationHistory(token)
      .then((rows) => {
        if (!cancelled) setHistory(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        setHistory([]);
        setHistoryError(describeWasteError(err, "Could not load classification history."));
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, historyReload]);

  useEffect(() => {
    if (!token || !canViewRecovery) {
      setRecoveryHistory([]);
      setRecoveryHistoryLoading(false);
      setRecoveryHistoryError(null);
      return;
    }
    let cancelled = false;
    setRecoveryHistoryLoading(true);
    setRecoveryHistoryError(null);
    fetchWasteRecovery(token)
      .then((rows) => {
        if (!cancelled) setRecoveryHistory(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        setRecoveryHistory([]);
        setRecoveryHistoryError(describeWasteError(err, "Could not load recovery records."));
      })
      .finally(() => {
        if (!cancelled) setRecoveryHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, canViewRecovery, recoveryHistoryReload]);

  const ruleByKey = useMemo(() => {
    const map = new Map<string, DisposalRule>();
    for (const rule of rules) map.set(rule.category_key, rule);
    return map;
  }, [rules]);

  const categoryLabel = (key: string): string => ruleByKey.get(key)?.display_name ?? key;

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setClassifyError(null);
    setModelUnavailable(false);
    setClassification(null);

    if (selected.type && !ALLOWED_IMAGE_TYPES.has(selected.type)) {
      setFile(null);
      setFileName(null);
      setPreviewUrl(null);
      setFileError("Unsupported image type. Upload a JPEG, PNG, or WEBP photo.");
      return;
    }
    if (selected.size > MAX_IMAGE_BYTES) {
      setFile(null);
      setFileName(null);
      setPreviewUrl(null);
      setFileError("Image exceeds the 5 MB upload limit.");
      return;
    }
    if (selected.size === 0) {
      setFile(null);
      setFileName(null);
      setPreviewUrl(null);
      setFileError("The selected file is empty.");
      return;
    }

    setFileError(null);
    setFile(selected);
    setFileName(selected.name);
    setPreviewUrl(URL.createObjectURL(selected));
  };

  const handleClassify = async () => {
    if (!token || !file) return;
    setClassifying(true);
    setClassifyError(null);
    setModelUnavailable(false);
    setClassification(null);
    try {
      const result = await classifyWasteImage(token, file);
      setClassification(result);
      setHistoryReload((value) => value + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setModelUnavailable(true);
      }
      setClassifyError(describeWasteError(err, "Classification request failed."));
    } finally {
      setClassifying(false);
    }
  };

  const handleCollectionSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setCollectionError(null);
    setCollectionSuccess(null);

    const weight = collectionWeight.trim() === "" ? NaN : Number(collectionWeight);
    const errors: string[] = [];
    if (!collectionCategory || !ruleByKey.has(collectionCategory)) {
      errors.push("Choose a configured waste category.");
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      errors.push("Collection weight must be greater than 0 kg.");
    }
    if (errors.length > 0) {
      setCollectionError(errors.join(" "));
      return;
    }

    setCollectionSubmitting(true);
    try {
      const record = await createWasteCollection(token, {
        category_key: collectionCategory,
        weight_kg: weight,
        source_type: "manual",
        notes: collectionNotes.trim(),
      });
      setCollectionSuccess(record);
      setSessionCollections((previous) => [record, ...previous]);
      setCollectionWeight("");
      setCollectionNotes("");
    } catch (err) {
      setCollectionError(describeWasteError(err, "Could not record collection."));
    } finally {
      setCollectionSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setRecoveryError(null);
    setRecoverySuccess(null);

    const weight = recoveryWeight.trim() === "" ? NaN : Number(recoveryWeight);
    const partner = recoveryPartner.trim();
    const key = evidenceKey.trim();
    const backend = evidenceBackend.trim();
    const collectionId = recoveryCollectionId.trim();
    const errors: string[] = [];

    if (!recoveryCategory || !ruleByKey.has(recoveryCategory)) {
      errors.push("Choose a configured waste category.");
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      errors.push("Recovery weight must be greater than 0 kg.");
    }
    if (partner.length < 2 || partner.length > 180) {
      errors.push("Recovery partner is required (2–180 characters).");
    }
    if (collectionId && !UUID_PATTERN.test(collectionId)) {
      errors.push("Collection ID must be a valid UUID or left blank.");
    }
    if (key.length > 260) {
      errors.push("Evidence storage key must be 260 characters or fewer.");
    }
    if (backend.length > 32) {
      errors.push("Evidence storage backend must be 32 characters or fewer.");
    }
    if (markVerified && !key) {
      errors.push(
        "Verified recovery requires an existing evidence storage key. Upload or store evidence first, or leave 'Mark as verified' unchecked to record an unverified recovery."
      );
    }
    if (errors.length > 0) {
      setRecoveryError(errors.join(" "));
      return;
    }

    setRecoverySubmitting(true);
    try {
      const record = await createWasteRecovery(token, {
        collection_id: collectionId || null,
        category_key: recoveryCategory,
        weight_kg: weight,
        recovery_partner: partner,
        evidence_storage_backend: backend || null,
        evidence_storage_key: key || null,
        mark_verified: markVerified,
        source_type: "manual",
      });
      setRecoverySuccess(record);
      setRecoveryHistoryReload((value) => value + 1);
      setRecoveryWeight("");
      setRecoveryPartner("");
      setRecoveryCollectionId("");
      setEvidenceBackend("");
      setEvidenceKey("");
      setMarkVerified(false);
    } catch (err) {
      setRecoveryError(describeWasteError(err, "Could not record recovery."));
    } finally {
      setRecoverySubmitting(false);
    }
  };

  if (!user || !token) {
    return (
      <div className="space-y-4">
        <div className="border-b border-[#2B624A] pb-4">
          <h2 className="font-display text-2xl font-bold text-white">
            Waste classification and recovery
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Disposal rules, advisory image classification, and evidence-backed recovery logs require
            an authenticated EcoLearn API session.
          </p>
        </div>
        <div
          role="status"
          className="rounded-[8px] border border-[#E5884A] bg-[#3B2418] p-5 text-sm text-[#FFE3D1]"
        >
          <p className="font-semibold text-white">Live authenticated session required</p>
          <p className="mt-2">
            {user?.previewOnly
              ? "Preview mode has no real access token, so waste APIs cannot be called. Sign in with a real account to load disposal rules, classify images, and use staff workflows."
              : "Your session is missing an access token. Sign in again to use the waste module."}
          </p>
        </div>
      </div>
    );
  }

  const topProbabilities = classification
    ? Object.entries(classification.probabilities)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B624A] pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Waste classification and recovery
          </h2>
          <p className="mt-1 text-sm text-[#B7CBC0]">
            Advisory sorting is strictly separated from collection records and evidence-backed staff
            recovery logs.
          </p>
        </div>
        {modelUnavailable ? (
          <StatusPill tone="burnt" label="Classifier unavailable (HTTP 503)" />
        ) : classification ? (
          <StatusPill tone="coffee" label="Advisory classification only" />
        ) : (
          <StatusPill tone="muted" label="Classification ≠ verified recovery" />
        )}
      </div>

      <figure className="relative isolate overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628]">
        <img
          src="/images/waste-recovery.jpg"
          alt=""
          aria-hidden="true"
          className="h-36 w-full object-cover sm:h-44"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0C241B]/90 via-[#0C241B]/55 to-transparent" />
        <figcaption className="absolute inset-y-0 left-0 flex max-w-xl flex-col justify-center px-5 py-4 sm:px-7">
          <span className="text-xs font-semibold text-[#F6B384]">Campus waste workflow</span>
          <span className="mt-1 font-display text-lg font-bold text-white sm:text-xl">
            Sort carefully. Verify recovery separately.
          </span>
          <span className="mt-1.5 text-xs text-[#D3E1D8]">
            Image classification is advisory only. Collection and verified recovery are separate
            staff records with evidence requirements.
          </span>
        </figcaption>
      </figure>

      {/* 1. Image classification */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <section className="rounded-[8px] border border-[#E5884A] bg-gradient-to-br from-[#B84E10] to-[#9E3F0B] p-5 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Camera className="h-4 w-4 text-[#FFE3D1]" aria-hidden="true" />
            <span>1. Capture or upload item photo</span>
          </div>
          <p className="mt-1.5 text-xs text-[#FFE3D1]">
            Image classification is advisory and never counts as verified recycled weight. Uploads
            are validated and stripped of EXIF/GPS metadata server-side.
          </p>

          <div className="mt-4 overflow-hidden rounded-[8px] border border-dashed border-white/35 bg-[#0C241B] p-4">
            {previewUrl ? (
              <div className="space-y-3">
                <img
                  src={previewUrl}
                  alt="Selected waste item preview"
                  className="max-h-60 w-full rounded-[6px] object-cover"
                />
                <p className="text-xs text-[#B7CBC0]">Selected: {fileName}</p>
              </div>
            ) : (
              <div className="flex flex-col items-center py-8 text-center">
                <Upload className="h-7 w-7 text-[#E87A33]" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-white">No image selected</p>
                <p className="mt-1 text-xs text-[#B7CBC0]">JPEG, PNG, or WEBP up to 5 MB</p>
              </div>
            )}
          </div>

          {fileError ? (
            <div
              role="alert"
              className="mt-3 rounded-[5px] border border-white/40 bg-[#29170E] px-3 py-2 text-xs text-[#FFE3D1]"
            >
              {fileError}
            </div>
          ) : null}

          <label className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-[6px] border border-[#2B624A] bg-[#0C241B] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1B4332]">
            <Camera className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
            <span>Take photo or browse</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={handleFile}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={() => void handleClassify()}
            disabled={!file || classifying || Boolean(fileError)}
            aria-busy={classifying}
            className="mt-3 w-full rounded-[6px] border border-[#E5884A] bg-[#0C241B] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#143628] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {classifying ? "Uploading and classifying…" : "Classify image via API"}
          </button>
        </section>

        <section className="space-y-4 lg:col-span-7">
          {classifyError ? (
            <div
              role="alert"
              className="rounded-[8px] border border-[#E5884A] bg-[#3B2418] p-5 text-sm text-[#FFE3D1]"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-white">
                    {modelUnavailable
                      ? "Classification model unavailable (HTTP 503)"
                      : "Classification request failed"}
                  </p>
                  <p className="mt-1.5">{classifyError}</p>
                  {modelUnavailable ? (
                    <p className="mt-2 text-xs text-[#EADBD0]">
                      No classification result was generated or saved. The server requires trained
                      MobileNetV3-Small weights at{" "}
                      <code className="font-semibold text-[#FFCAA5]">
                        ml/waste/mobilenetv3_waste.pt
                      </code>{" "}
                      before this endpoint can return predictions.
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {classification ? (
            <div className="space-y-4 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#B7CBC0]">
                    Advisory image classification
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-white">
                    {classification.disposal_rule?.display_name ??
                      categoryLabel(classification.category_key)}
                  </p>
                  <p className="mt-1 text-xs text-[#B7CBC0]">
                    Model {classification.model_version} · {formatTimestamp(classification.created_at)}
                  </p>
                </div>
                <StatusPill
                  tone={classification.needs_human_review ? "burnt" : "coffee"}
                  label={`Confidence ${formatPercent(classification.confidence)}`}
                />
              </div>

              {classification.needs_human_review ? (
                <div
                  role="alert"
                  className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-4 py-3 text-sm text-[#FFE3D1]"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87A33]" aria-hidden="true" />
                    <div>
                      <p className="font-semibold text-white">Human review required</p>
                      <p className="mt-1 text-xs">
                        The model confidence or top-2 margin is below the review threshold. Treat this
                        prediction as uncertain and verify the item manually before sorting.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#B7CBC0]">
                  Top-2 margin: {formatPercent(classification.top2_margin)}. Even confident
                  predictions are advisory only.
                </p>
              )}

              {classification.advisory_second_opinion ? (
                <div className="rounded-[6px] border border-[#6B4531] bg-[#29170E] px-4 py-3 text-xs text-[#EADBD0]">
                  <p className="font-semibold text-white">
                    Advisory second opinion ({classification.advisory_second_opinion.label})
                  </p>
                  <p className="mt-1">
                    {classification.advisory_second_opinion.provider} /{" "}
                    {classification.advisory_second_opinion.model}
                  </p>
                  {classification.advisory_second_opinion.warnings.length > 0 ? (
                    <ul className="mt-1 list-disc pl-4 text-[#FFE3D1]">
                      {classification.advisory_second_opinion.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  ) : null}
                  <pre className="mt-2 overflow-x-auto rounded bg-black/25 p-2 text-[11px] text-[#EADBD0]">
                    {JSON.stringify(classification.advisory_second_opinion.suggestion, null, 2)}
                  </pre>
                </div>
              ) : null}

              {topProbabilities.length > 0 ? (
                <div>
                  <p className="text-xs font-semibold text-[#EADBD0]">Class probabilities</p>
                  <ul className="mt-2 space-y-1.5">
                    {topProbabilities.map(([category, probability]) => (
                      <li key={category} className="text-xs text-[#B7CBC0]">
                        <div className="flex justify-between gap-2">
                          <span>{categoryLabel(category)}</span>
                          <span className="tabular-nums">{formatPercent(probability)}</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-[#0C241B]">
                          <div
                            className="h-full rounded bg-[#E87A33]"
                            style={{ width: `${Math.min(100, Math.max(0, probability * 100))}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {classification.disposal_rule ? (
                <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone="forest" label={classification.disposal_rule.bin_label} />
                    <StatusPill
                      tone={classification.disposal_rule.recyclable ? "forest" : "coffee"}
                      label={classification.disposal_rule.recyclable ? "Recyclable category" : "Not recyclable"}
                    />
                    {classification.disposal_rule.requires_special_handling ? (
                      <StatusPill tone="burnt" label="Special handling" />
                    ) : null}
                  </div>
                  <p className="mt-3 text-[#EADBD0]">{classification.disposal_rule.instructions}</p>
                  {classification.disposal_rule.collector_note ? (
                    <p className="mt-2 text-xs text-[#B7CBC0]">
                      Collector note: {classification.disposal_rule.collector_note}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="rounded-[6px] border border-[#6B4531] bg-[#29170E] px-3 py-2 text-xs text-[#EADBD0]">
                  No disposal rule is configured for category{" "}
                  <code>{classification.category_key}</code>.
                </p>
              )}

              <div className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-4 py-3 text-xs text-[#FFE3D1]">
                <strong className="text-white">Not verified recovery:</strong> {classification.honesty_note}
              </div>
            </div>
          ) : !classifyError ? (
            <div className="rounded-[8px] border border-dashed border-[#6B4531] bg-[#29170E]/85 px-5 py-7 text-sm">
              <p className="font-semibold text-white">No classification result yet</p>
              <p className="mt-2 max-w-lg text-[#EADBD0]">
                Select a JPEG, PNG, or WEBP photo and submit it to{" "}
                <code>POST /api/waste/classify</code>. The backend returns a category, confidence
                score, human-review flag, and disposal rule — or an honest HTTP 503 if trained model
                weights are unavailable.
              </p>
            </div>
          ) : null}
        </section>
      </div>

      {/* 2. Disposal rules */}
      <section className="overflow-hidden rounded-[8px] border border-[#2B624A] bg-[#143628]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B624A] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Recycle className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
            <span>Campus disposal rules (from API)</span>
          </div>
          <div className="flex items-center gap-2">
            {!rulesLoading && !rulesError ? (
              <span className="text-xs text-[#B7CBC0]">
                {rules.length} {rules.length === 1 ? "category" : "categories"}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setRulesReload((value) => value + 1)}
              className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-2.5 py-1 text-xs font-semibold text-[#EADBD0] hover:border-[#E87A33] hover:text-white"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        {rulesLoading ? (
          <div role="status" className="px-4 py-5 text-sm text-[#B7CBC0]">
            Loading disposal rules from the API…
          </div>
        ) : rulesError ? (
          <div role="alert" className="m-4 rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]">
            {rulesError}
          </div>
        ) : rules.length === 0 ? (
          <div className="px-4 py-5 text-sm text-[#EADBD0]">
            No disposal rules are configured yet. An administrator must add them through the waste
            rules API before staff can record category-based collections or recovery.
          </div>
        ) : (
          <div className="divide-y divide-[#2B624A]/75">
            {rules.map((rule) => (
              <div key={rule.category_key} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="max-w-2xl">
                  <span className="font-semibold text-white">{rule.display_name}</span>
                  <p className="mt-0.5 text-xs text-[#B7CBC0]">{rule.instructions}</p>
                  {rule.collector_note ? (
                    <p className="mt-1 text-xs text-[#9EB9AA]">Collector: {rule.collector_note}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusPill tone={rule.recyclable ? "forest" : "coffee"} label={rule.bin_label} />
                  {rule.requires_special_handling ? (
                    <StatusPill tone="burnt" label="Special handling" />
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Classification history */}
      <section className="space-y-3 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Classification history
            </h3>
            <p className="text-xs text-[#B7CBC0]">
              From <code>GET /api/waste/classifications</code>. Waste staff and admins see all
              records; other roles see only their own.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setHistoryReload((value) => value + 1)}
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-xs font-semibold text-[#EADBD0] hover:border-[#E87A33] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>

        {historyLoading ? (
          <div role="status" className="text-sm text-[#B7CBC0]">
            Loading classification history…
          </div>
        ) : historyError ? (
          <div role="alert" className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]">
            {historyError}
          </div>
        ) : history.length === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-4 py-5 text-sm text-[#EADBD0]">
            No classification history yet. Successful classifications appear here; failed or HTTP
            503 requests never create records.
          </div>
        ) : (
          <ul className="divide-y divide-[#2B624A]/75">
            {history.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-white">{categoryLabel(item.category_key)}</p>
                  <p className="mt-0.5 text-xs text-[#B7CBC0]">
                    {formatTimestamp(item.created_at)} · model {item.model_version}
                  </p>
                  {item.advisory_second_opinion ? (
                    <p className="mt-1 text-xs text-[#FFCAA5]">
                      Advisory second opinion: {item.advisory_second_opinion.provider} /{" "}
                      {item.advisory_second_opinion.model}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusPill tone="coffee" label={`Confidence ${formatPercent(item.confidence)}`} />
                  {item.needs_human_review ? (
                    <StatusPill tone="burnt" label="Human review required" />
                  ) : (
                    <StatusPill tone="muted" label="Advisory only" />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 4. Staff collection + recovery workflows */}
      {canRecord ? (
        <section className="space-y-4 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
          <div>
            <h3 className="font-display text-lg font-bold text-white">Waste staff operations</h3>
            <p className="mt-1 text-xs text-[#B7CBC0]">
              Collection records and recovery records are separate from image classification.
              Collection is bulk handling; only a recovery record with stored evidence can be marked
              verified.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Collection */}
            <form
              onSubmit={handleCollectionSubmit}
              noValidate
              className="space-y-3 rounded-[8px] border border-[#2B624A] bg-[#0C241B] p-4"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Recycle className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
                <span>Record waste collection</span>
              </div>
              <p className="text-xs text-[#B7CBC0]">
                Posts to <code>POST /api/waste/collections</code>. This is not verified recovery.
              </p>

              <label className="block text-xs font-medium text-[#B7CBC0]">
                Waste category
                <select
                  value={collectionCategory}
                  onChange={(e) => setCollectionCategory(e.target.value)}
                  disabled={rules.length === 0}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white disabled:opacity-60"
                >
                  {rules.length === 0 ? <option value="">No disposal rules loaded</option> : null}
                  {rules.map((rule) => (
                    <option key={rule.category_key} value={rule.category_key}>
                      {rule.display_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-[#B7CBC0]">
                Weight (kg)
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={collectionWeight}
                  onChange={(e) => setCollectionWeight(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white tabular-nums"
                />
              </label>

              <label className="block text-xs font-medium text-[#B7CBC0]">
                Notes
                <textarea
                  rows={2}
                  value={collectionNotes}
                  onChange={(e) => setCollectionNotes(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white"
                />
              </label>

              {collectionError ? (
                <div role="alert" className="rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]">
                  {collectionError}
                </div>
              ) : null}

              {collectionSuccess ? (
                <div role="status" className="rounded-[5px] border border-[#2B624A] bg-[#1B4332] px-3 py-2 text-xs text-white">
                  Collection recorded: {collectionSuccess.weight_kg} kg of{" "}
                  {categoryLabel(collectionSuccess.category_key)} (record{" "}
                  <code>{collectionSuccess.id}</code>). Not counted as recovery.
                </div>
              ) : null}

              <button
                type="submit"
                disabled={collectionSubmitting || rules.length === 0}
                aria-busy={collectionSubmitting}
                className="w-full rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-4 py-2 text-sm font-semibold text-white hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {collectionSubmitting ? "Recording collection…" : "Record collection"}
              </button>
            </form>

            {/* Recovery */}
            <form
              onSubmit={handleRecoverySubmit}
              noValidate
              className="space-y-3 rounded-[8px] border border-[#2B624A] bg-[#0C241B] p-4"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="h-4 w-4 text-[#E87A33]" aria-hidden="true" />
                <span>Record recovery</span>
              </div>
              <p className="text-xs text-[#B7CBC0]">
                Posts to <code>POST /api/waste/recovery</code>. Marking a record verified requires an
                existing stored evidence key; the backend rejects verified records without evidence
                with HTTP 422.
              </p>

              <div className="rounded-[5px] border border-[#6B4531] bg-[#29170E] px-3 py-2 text-[11px] text-[#EADBD0]">
                <strong className="text-white">Evidence upload limitation:</strong> the current
                backend has no evidence upload endpoint. Enter an evidence storage key that already
                exists in private document storage. Without one, only an unverified recovery record
                can be saved.
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[#B7CBC0]">
                  Waste category
                  <select
                    value={recoveryCategory}
                    onChange={(e) => setRecoveryCategory(e.target.value)}
                    disabled={rules.length === 0}
                    className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white disabled:opacity-60"
                  >
                    {rules.length === 0 ? <option value="">No disposal rules loaded</option> : null}
                    {rules.map((rule) => (
                      <option key={rule.category_key} value={rule.category_key}>
                        {rule.display_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-[#B7CBC0]">
                  Weight (kg)
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={recoveryWeight}
                    onChange={(e) => setRecoveryWeight(e.target.value)}
                    className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white tabular-nums"
                  />
                </label>
              </div>

              <label className="block text-xs font-medium text-[#B7CBC0]">
                Recovery partner
                <input
                  type="text"
                  maxLength={180}
                  value={recoveryPartner}
                  onChange={(e) => setRecoveryPartner(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white"
                />
              </label>

              <label className="block text-xs font-medium text-[#B7CBC0]">
                Collection ID (optional UUID)
                <input
                  type="text"
                  value={recoveryCollectionId}
                  onChange={(e) => setRecoveryCollectionId(e.target.value)}
                  className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[#B7CBC0]">
                  Evidence backend (optional)
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="local, r2, b2…"
                    value={evidenceBackend}
                    onChange={(e) => setEvidenceBackend(e.target.value)}
                    className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white"
                  />
                </label>
                <label className="block text-xs font-medium text-[#B7CBC0]">
                  Evidence storage key
                  <input
                    type="text"
                    maxLength={260}
                    placeholder="evidence/receipt-001.pdf"
                    value={evidenceKey}
                    onChange={(e) => setEvidenceKey(e.target.value)}
                    className="mt-1 w-full rounded-[5px] border border-[#2B624A] bg-[#143628] px-3 py-2 text-sm text-white"
                  />
                </label>
              </div>

              <label className="flex items-start gap-2 text-xs text-[#EADBD0]">
                <input
                  type="checkbox"
                  checked={markVerified}
                  onChange={(e) => setMarkVerified(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Mark as verified recovery (requires an evidence storage key above; otherwise the
                  request is blocked here and by the API).
                </span>
              </label>

              {recoveryError ? (
                <div role="alert" className="rounded-[5px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]">
                  {recoveryError}
                </div>
              ) : null}

              {recoverySuccess ? (
                <div role="status" className="rounded-[5px] border border-[#2B624A] bg-[#1B4332] px-3 py-2 text-xs text-white">
                  {recoverySuccess.verified ? (
                    <>
                      Verified recovery recorded: {recoverySuccess.weight_kg} kg of{" "}
                      {categoryLabel(recoverySuccess.category_key)} with evidence reference.
                    </>
                  ) : (
                    <>
                      Unverified recovery recorded: {recoverySuccess.weight_kg} kg of{" "}
                      {categoryLabel(recoverySuccess.category_key)}. No verification or evidence
                      claim was made.
                    </>
                  )}{" "}
                  (record <code>{recoverySuccess.id}</code>)
                </div>
              ) : null}

              <button
                type="submit"
                disabled={recoverySubmitting || rules.length === 0}
                aria-busy={recoverySubmitting}
                className="w-full rounded-[5px] border border-[#E5884A] bg-[#B84E10] px-4 py-2 text-sm font-semibold text-white hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {recoverySubmitting
                  ? "Recording recovery…"
                  : markVerified
                    ? "Record verified recovery"
                    : "Record unverified recovery"}
              </button>
            </form>
          </div>

          {sessionCollections.length > 0 ? (
            <div className="rounded-[6px] border border-[#2B624A] bg-[#0C241B] p-4 text-sm">
              <p className="font-semibold text-white">Collections recorded in this session</p>
              <p className="mt-0.5 text-xs text-[#B7CBC0]">
                The backend does not expose a collection-history GET endpoint yet, so this list only
                shows API responses from the current browser session.
              </p>
              <ul className="mt-2 space-y-1 text-xs text-[#EADBD0]">
                {sessionCollections.map((item) => (
                  <li key={item.id}>
                    {item.weight_kg} kg · {categoryLabel(item.category_key)} ·{" "}
                    <code>{item.id}</code>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 5. Recovery history */}
      {canViewRecovery ? (
        <section className="space-y-3 rounded-[8px] border border-[#2B624A] bg-[#143628] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-white">Recovery records</h3>
              <p className="text-xs text-[#B7CBC0]">
                From <code>GET /api/waste/recovery</code>. Only records marked verified with evidence
                count toward verified recovery totals.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRecoveryHistoryReload((value) => value + 1)}
              className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#2B624A] bg-[#0C241B] px-3 py-1.5 text-xs font-semibold text-[#EADBD0] hover:border-[#E87A33] hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>

          {recoveryHistoryLoading ? (
            <div role="status" className="text-sm text-[#B7CBC0]">
              Loading recovery records…
            </div>
          ) : recoveryHistoryError ? (
            <div role="alert" className="rounded-[6px] border border-[#E5884A] bg-[#3B2418] px-3 py-2 text-xs text-[#FFE3D1]">
              {recoveryHistoryError}
            </div>
          ) : recoveryHistory.length === 0 ? (
            <div className="rounded-[6px] border border-dashed border-[#6B4531] bg-[#29170E]/70 px-4 py-5 text-sm text-[#EADBD0]">
              No recovery records yet. Verified recovery requires an evidence-backed staff record;
              image classifications are never counted here.
            </div>
          ) : (
            <ul className="divide-y divide-[#2B624A]/75">
              {recoveryHistory.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-semibold text-white">
                      {item.weight_kg} kg · {categoryLabel(item.category_key)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#B7CBC0]">
                      {item.recovery_partner} · {formatTimestamp(item.recovered_at)} · source{" "}
                      {item.source_type}
                    </p>
                  </div>
                  {item.verified ? (
                    <StatusPill tone="forest" label="Verified with evidence" />
                  ) : (
                    <StatusPill tone="burnt" label="Unverified — not counted" />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <div className="flex items-start gap-2 rounded-[8px] border border-[#6B4531] bg-[#29170E]/70 px-4 py-3 text-xs text-[#EADBD0]">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E87A33]" aria-hidden="true" />
        <p>
          <strong className="text-white">Separation of records:</strong> image classification is an
          advisory prediction with confidence; collection is a bulk handling record; verified
          recovery requires an evidence storage key and is the only category counted as recovered.
        </p>
      </div>
    </div>
  );
}
