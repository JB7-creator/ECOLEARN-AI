import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  ClipboardList,
  History,
  Info,
  Loader2,
  Recycle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
import { EmptyDataState, PageBanner, StatusPill } from "../components/ui";
import { HERO_MEDIA } from "../lib/media";

type WasteTab = "sort" | "bins" | "history" | "staff";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RECOVERY_VIEW_ROLES = new Set(["waste_staff", "management", "admin"]);
const RECORDING_ROLES = new Set(["waste_staff", "admin"]);

function binAccentColor(hint: string): { border: string; badge: string; dot: string } {
  const h = hint.toLowerCase();
  if (h.includes("blue")) return { border: "border-l-[#1D6FA5]", badge: "bg-[#E9F3FA] text-[#124B6B]", dot: "bg-[#1D6FA5]" };
  if (h.includes("green")) return { border: "border-l-[#1B7A4A]", badge: "bg-[#E8F5ED] text-[#145334]", dot: "bg-[#1B7A4A]" };
  if (h.includes("yellow")) return { border: "border-l-[#D49415]", badge: "bg-[#FFF7E6] text-[#8A5A03]", dot: "bg-[#D49415]" };
  if (h.includes("amber") || h.includes("orange") || h.includes("red")) {
    return { border: "border-l-[#B84E10]", badge: "bg-[#FFF2E8] text-[#9E3F0B]", dot: "bg-[#B84E10]" };
  }
  if (h.includes("white") || h.includes("clear")) {
    return { border: "border-l-[#6B7E74]", badge: "bg-[#F1F5F3] text-[#344A3F]", dot: "bg-[#9AA8A1]" };
  }
  return { border: "border-l-[#37413C]", badge: "bg-[#EFF2F0] text-[#2F3D36]", dot: "bg-[#37413C]" };
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function describeWasteError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 503) {
      return "Photo identification is temporarily unavailable. You can still check the Campus bin guide for sorting instructions.";
    }
    if (err.status === 401) return "Your session has expired. Sign in again to continue.";
    if (err.status === 403) return err.message || "You do not have permission for this action.";
    if (err.status === 400 || err.status === 413) {
      return err.message || "That image could not be processed. Try another JPEG, PNG, or WEBP photo under 5 MB.";
    }
    return err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

const PREVIEW_BINS = [
  {
    key: "plastic",
    name: "Clean plastics",
    bin: "Blue bin",
    color: "blue",
    instructions: "Empty, rinse, and flatten PET bottles and containers before placing in the blue bin.",
  },
  {
    key: "paper",
    name: "Paper & cardboard",
    bin: "Green bin",
    color: "green",
    instructions: "Keep paper dry and flatten cardboard boxes. Avoid food-stained wrappers.",
  },
  {
    key: "metal",
    name: "Metals & cans",
    bin: "Yellow bin",
    color: "yellow",
    instructions: "Empty beverage cans and clean tins. Keep sharp edges protected.",
  },
  {
    key: "e_waste",
    name: "Electronic waste",
    bin: "E-waste drop-off",
    color: "amber",
    instructions: "Batteries, cables, phones, and circuit boards go strictly to the campus e-waste point.",
  },
  {
    key: "glass",
    name: "Glass bottles",
    bin: "White / clear bin",
    color: "white",
    instructions: "Place intact glass carefully. Wrap broken glass separately for staff collection.",
  },
  {
    key: "general",
    name: "General residual",
    bin: "Black bin",
    color: "slate",
    instructions: "Contaminated wrappers, tissues, and mixed items that cannot be cleanly recovered.",
  },
];

function BinGuideGrid({ rules }: { rules: DisposalRule[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rules.map((rule) => {
        const accent = binAccentColor(rule.bin_color_hint || rule.bin_label);
        return (
          <article
            key={rule.category_key}
            className={`eco-card-interactive flex flex-col border-l-4 p-5 ${accent.border}`}
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#0C241B]">
                {rule.display_name}
              </h3>
              <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${accent.badge}`}>
                <span className={`h-2 w-2 rounded-full ${accent.dot}`} aria-hidden="true" />
                {rule.bin_label}
              </span>
            </div>
            <p className="mt-2.5 flex-1 text-xs leading-5 text-[#566B60]">{rule.instructions}</p>
            <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#EDF1EE] pt-3">
              <StatusPill
                tone={rule.recyclable ? "forest" : "muted"}
                label={rule.recyclable ? "Recyclable" : "Residual"}
              />
              {rule.requires_special_handling ? (
                <StatusPill tone="burnt" label="Special handling" />
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function WasteModule() {
  const { user } = useAuth();
  const token = user?.token ?? null;
  const canRecord = user ? RECORDING_ROLES.has(user.role) : false;
  const canViewRecovery = user ? RECOVERY_VIEW_ROLES.has(user.role) : false;

  const [tab, setTab] = useState<WasteTab>("sort");

  // Disposal rules
  const [rules, setRules] = useState<DisposalRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [rulesReload, setRulesReload] = useState(0);

  // Image classification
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

  // Staff collection
  const [collectionCategory, setCollectionCategory] = useState("");
  const [collectionWeight, setCollectionWeight] = useState("");
  const [collectionNotes, setCollectionNotes] = useState("");
  const [collectionSubmitting, setCollectionSubmitting] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [collectionSuccess, setCollectionSuccess] = useState<CollectionResult | null>(null);
  const [sessionCollections, setSessionCollections] = useState<CollectionResult[]>([]);

  // Staff recovery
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
    if (!token) return;
    let cancelled = false;
    setRulesLoading(true);
    setRulesError(null);
    fetchDisposalRules(token)
      .then((rows) => {
        if (cancelled) return;
        setRules(rows);
        setCollectionCategory((cur) =>
          cur && rows.some((r) => r.category_key === cur) ? cur : rows[0]?.category_key ?? ""
        );
        setRecoveryCategory((cur) =>
          cur && rows.some((r) => r.category_key === cur) ? cur : rows[0]?.category_key ?? ""
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setRules([]);
        setRulesError(describeWasteError(err, "Could not load campus disposal rules."));
      })
      .finally(() => {
        if (!cancelled) setRulesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, rulesReload]);

  useEffect(() => {
    if (!token) return;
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
        setHistoryError(describeWasteError(err, "Could not load scan history."));
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, historyReload]);

  useEffect(() => {
    if (!token || !canViewRecovery) return;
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

  const categoryLabel = (key: string): string =>
    ruleByKey.get(key)?.display_name ?? key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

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
      setFileError("Please choose a JPEG, PNG, or WEBP image.");
      return;
    }
    if (selected.size > MAX_IMAGE_BYTES) {
      setFile(null);
      setFileName(null);
      setPreviewUrl(null);
      setFileError("That image is larger than 5 MB. Choose a smaller photo.");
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

  const clearSelectedFile = () => {
    setFile(null);
    setFileName(null);
    setPreviewUrl(null);
    setFileError(null);
    setClassifyError(null);
    setClassification(null);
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
      if (err instanceof ApiError && err.status === 503) setModelUnavailable(true);
      setClassifyError(describeWasteError(err, "Could not identify that photo right now."));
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
    if (!collectionCategory || !ruleByKey.has(collectionCategory)) {
      setCollectionError("Choose a configured waste category.");
      return;
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      setCollectionError("Collection weight must be greater than 0 kg.");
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
      setSessionCollections((prev) => [record, ...prev]);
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
    if (markVerified && !key) {
      errors.push("Verified recovery requires an evidence storage key.");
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
      setRecoveryHistoryReload((v) => v + 1);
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

  // Preview mode: crisp bin guide + clear sign-in notice
  if (!user || !token) {
    return (
      <div className="space-y-6">
        <PageBanner
          eyebrow="Waste sorting & campus bins"
          title="Sort accurately,"
          accentWord="recycle responsibly"
          description="Check which campus bin to use for any item. Sorting advice is separate from verified recycling records."
          imageSrc={HERO_MEDIA.wasteSorting.src}
          imageAlt={HERO_MEDIA.wasteSorting.alt}
          caption={HERO_MEDIA.wasteSorting.caption}
        />

        <div className="rounded-[10px] border border-[#E6C7AE] bg-[#FAF3ED] px-4 py-3 text-sm text-[#4A2E1F]">
          <span className="font-semibold text-[#3B2418]">Sign in to scan items.</span>{" "}
          Photo identification and your personal scan history require an active account. Browse the campus bin guide below anytime.
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PREVIEW_BINS.map((b) => {
            const accent = binAccentColor(b.color);
            return (
              <article key={b.key} className={`eco-card-interactive border-l-4 p-5 ${accent.border}`}>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-[#0C241B]">{b.name}</h2>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${accent.badge}`}>
                    <span className={`h-2 w-2 rounded-full ${accent.dot}`} aria-hidden="true" />
                    {b.bin}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-5 text-[#566B60]">{b.instructions}</p>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  const topProbabilities = classification
    ? Object.entries(classification.probabilities)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
    : [];

  const tabs: { key: WasteTab; label: string; icon: typeof Camera }[] = [
    { key: "sort", label: "Sort an item", icon: Camera },
    { key: "bins", label: `Bin guide (${rules.length})`, icon: Recycle },
    { key: "history", label: `Scan history (${history.length})`, icon: History },
    ...(canRecord || canViewRecovery
      ? [{ key: "staff" as const, label: "Staff records", icon: ClipboardList }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageBanner
        eyebrow="Campus waste workflow"
        title="Waste sorting &"
        accentWord="bin guide"
        description="Upload a photo to get sorting advice and the right campus bin. Classifications guide sorting and do not count as verified recycling."
        imageSrc={HERO_MEDIA.wasteSorting.src}
        imageAlt={HERO_MEDIA.wasteSorting.alt}
        caption={HERO_MEDIA.wasteSorting.caption}
      />

      {/* Clean Tab Bar */}
      <div
        role="tablist"
        aria-label="Waste sorting sections"
        className="flex flex-wrap gap-2 border-b border-[#E3E9E4] pb-3"
      >
        {tabs.map(({ key, label, icon: Icon }) => {
          const selected = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(key)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-all ${
                selected
                  ? "bg-[#B84E10] text-white shadow-sm"
                  : "border border-[#DCE3DF] bg-white text-[#344A3F] hover:border-[#B84E10]/60 hover:text-[#0C241B]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Sort an item (Symmetric 2-Column Workbench) */}
      {tab === "sort" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Upload / Camera Card */}
          <section className="eco-card space-y-4 p-6 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFF2E8] text-[#B84E10]">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="font-display text-base font-bold text-[#0C241B]">
                  1. Upload or snap item
                </h2>
              </div>
              {file ? (
                <button
                  type="button"
                  onClick={clearSelectedFile}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#566B60] hover:text-[#B84E10]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              ) : null}
            </div>

            {previewUrl ? (
              <div className="space-y-2.5">
                <div className="relative overflow-hidden rounded-[12px] border border-[#E2E8E4] bg-[#F7F9F8]">
                  <img
                    src={previewUrl}
                    alt="Selected waste item preview"
                    className="h-64 w-full object-cover"
                  />
                  {classifying ? <div aria-hidden="true" className="scan-beam" /> : null}
                </div>
                <p className="truncate text-xs text-[#566B60]">{fileName}</p>
              </div>
            ) : (
              <label className="flex h-64 cursor-pointer flex-col items-center justify-center rounded-[12px] border-2 border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-5 text-center transition-colors hover:border-[#B84E10] hover:bg-[#FFF8F2]">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#B84E10] shadow-sm">
                  <Upload className="h-5 w-5" aria-hidden="true" />
                </span>
                <p className="mt-3 text-sm font-semibold text-[#0C241B]">
                  Click to choose or take a photo
                </p>
                <p className="mt-1 text-xs text-[#566B60]">
                  JPEG, PNG, or WEBP up to 5 MB
                </p>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={handleFile}
                  className="sr-only"
                />
              </label>
            )}

            {fileError ? (
              <div role="alert" className="rounded-[9px] border border-[#F0C29E] bg-[#FFF4EB] px-3.5 py-2.5 text-xs text-[#7A3109]">
                {fileError}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#DCE3DF] bg-white px-4 text-sm font-semibold text-[#1B4332] transition-colors hover:border-[#1B4332] hover:bg-[#F5F9F6]">
                <Camera className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                <span>{file ? "Change photo" : "Browse photo"}</span>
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
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#B84E10] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#9E3F0B] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {classifying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Scanning…
                  </>
                ) : (
                  <>
                    <Recycle className="h-4 w-4" aria-hidden="true" />
                    Identify item
                  </>
                )}
              </button>
            </div>

            <p className="flex items-start gap-2 rounded-[9px] bg-[#F5F8F6] px-3 py-2 text-[11px] leading-4 text-[#566B60]">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1B4332]" aria-hidden="true" />
              Location and camera metadata are automatically stripped from uploaded photos.
            </p>
          </section>

          {/* Result Card */}
          <section className="eco-card space-y-5 p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E8F3EC] text-[#1B4332]">
                  <Recycle className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="font-display text-base font-bold text-[#0C241B]">
                  2. Sorting guidance
                </h2>
              </div>
              {classification ? (
                <StatusPill
                  tone={classification.needs_human_review ? "burnt" : "forest"}
                  label={`${formatPercent(classification.confidence)} confidence`}
                />
              ) : null}
            </div>

            {classifyError ? (
              <div role="alert" className="space-y-3 rounded-[12px] border border-[#F0C29E] bg-[#FFF4EB] p-5 text-sm text-[#7A3109]">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-[#3B2418]">
                      {modelUnavailable ? "Photo scanning is currently offline" : "Could not identify that photo"}
                    </p>
                    <p className="mt-1 text-xs leading-5">{classifyError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab("bins")}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-white px-3.5 text-xs font-semibold text-[#1B4332] shadow-sm hover:text-[#B84E10]"
                >
                  Open campus bin guide
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : classification ? (
              <div className="space-y-4">
                <div>
                  <p className="font-display text-2xl font-bold text-[#0C241B]">
                    {classification.disposal_rule?.display_name ??
                      categoryLabel(classification.category_key)}
                  </p>
                  <p className="mt-1 text-xs text-[#566B60]">
                    Advisory suggestion · {formatTimestamp(classification.created_at)}
                  </p>
                </div>

                {classification.needs_human_review ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[10px] border border-[#F0C29E] bg-[#FFF4EB] px-4 py-3 text-xs text-[#7A3109]"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
                    <p>
                      <strong className="text-[#3B2418]">Double-check this item.</strong>{" "}
                      Confidence is modest, so verify the material before choosing a bin.
                    </p>
                  </div>
                ) : null}

                {classification.disposal_rule ? (
                  <div className="rounded-[12px] border border-[#C2DACB] bg-[#F3F8F5] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill tone="forest" label={classification.disposal_rule.bin_label} />
                      <StatusPill
                        tone={classification.disposal_rule.recyclable ? "forest" : "muted"}
                        label={
                          classification.disposal_rule.recyclable
                            ? "Recyclable category"
                            : "Residual waste"
                        }
                      />
                      {classification.disposal_rule.requires_special_handling ? (
                        <StatusPill tone="burnt" label="Special handling" />
                      ) : null}
                    </div>
                    <p className="mt-3 text-sm leading-6 text-[#2E4237]">
                      {classification.disposal_rule.instructions}
                    </p>
                    {classification.disposal_rule.collector_note ? (
                      <p className="mt-2 text-xs text-[#566B60]">
                        Note: {classification.disposal_rule.collector_note}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {topProbabilities.length > 0 ? (
                  <div className="rounded-[12px] border border-[#E2E8E4] bg-[#FAFBFB] p-4">
                    <p className="text-xs font-semibold text-[#0C241B]">Confidence breakdown</p>
                    <div className="mt-2 h-40 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={topProbabilities.map(([category, probability]) => ({
                            name: categoryLabel(category),
                            pct: Number((probability * 100).toFixed(1)),
                          }))}
                          layout="vertical"
                          margin={{ left: 6, right: 18, top: 4, bottom: 0 }}
                        >
                          <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: "#566B60" }} axisLine={false} tickLine={false} />
                          <YAxis type="category" dataKey="name" width={92} tick={{ fontSize: 11, fill: "#0C241B" }} axisLine={false} tickLine={false} />
                          <Tooltip formatter={(v: number) => [`${v.toFixed(1)}%`, "Confidence"]} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                          <Bar dataKey="pct" radius={[0, 6, 6, 0]} animationDuration={650} animationEasing="ease-out">
                            {topProbabilities.map(([category], idx) => (
                              <Cell key={category} fill={idx === 0 ? "#B84E10" : "#1B4332"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-start gap-2 rounded-[10px] border border-[#E5D6C8] bg-[#FAF5F0] px-4 py-3 text-xs leading-5 text-[#5E4535]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
                  <span>{classification.honesty_note}</span>
                </div>
              </div>
            ) : (
              <div className="space-y-5 py-2">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    { step: "1", title: "Take a clear photo", text: "Hold the item in daylight against a simple background." },
                    { step: "2", title: "Check bin advice", text: "Review the confidence score and disposal steps." },
                    { step: "3", title: "Sort cleanly", text: "Empty and rinse containers before dropping them in." },
                  ].map((s) => (
                    <div key={s.step} className="rounded-[12px] border border-[#E2E8E4] bg-[#F7FAF8] p-4">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1B4332] text-xs font-bold text-white">
                        {s.step}
                      </span>
                      <p className="mt-2.5 text-sm font-semibold text-[#0C241B]">{s.title}</p>
                      <p className="mt-1 text-xs leading-5 text-[#566B60]">{s.text}</p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E5D6C8] bg-[#FAF5F0] px-4 py-3 text-xs text-[#4A2E1F]">
                  <span>Not sure about a category? Check the color-coded campus bin guide.</span>
                  <button
                    type="button"
                    onClick={() => setTab("bins")}
                    className="inline-flex items-center gap-1 font-semibold text-[#B84E10] hover:text-[#9E3F0B]"
                  >
                    View bin guide
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* Tab 2: Campus Bin Guide */}
      {tab === "bins" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0C241B]">
                Campus disposal rules
              </h2>
              <p className="text-xs text-[#566B60]">
                Follow these local bin instructions to reduce contamination.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRulesReload((v) => v + 1)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F] hover:border-[#B84E10]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>

          {rulesLoading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="eco-card h-36 animate-pulse bg-[#EFF3F0]" />
              ))}
            </div>
          ) : rulesError ? (
            <div role="alert" className="eco-card border-[#F0C29E] bg-[#FFF4EB] p-4 text-sm text-[#7A3109]">
              {rulesError}
            </div>
          ) : rules.length === 0 ? (
            <EmptyDataState
              title="No disposal rules configured yet"
              description="Campus administrators will add local bin categories here."
            />
          ) : (
            <BinGuideGrid rules={rules} />
          )}
        </section>
      ) : null}

      {/* Tab 3: Scan History */}
      {tab === "history" ? (
        <section className="eco-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0C241B]">
                Scan history
              </h2>
              <p className="text-xs text-[#566B60]">
                Your past photo checks (advisory sorting records only).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setHistoryReload((v) => v + 1)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F] hover:border-[#B84E10]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>

          {historyLoading ? (
            <p role="status" className="text-sm text-[#566B60]">Loading history…</p>
          ) : historyError ? (
            <div role="alert" className="rounded-[9px] border border-[#F0C29E] bg-[#FFF4EB] p-3 text-xs text-[#7A3109]">
              {historyError}
            </div>
          ) : history.length === 0 ? (
            <EmptyDataState
              title="No scans yet"
              description="Identify a waste item in the Sort an item tab to see your scan history here."
              action={
                <button
                  type="button"
                  onClick={() => setTab("sort")}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3.5 text-xs font-semibold text-white"
                >
                  Sort an item
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              }
            />
          ) : (
            <ul className="divide-y divide-[#EDF1EE]">
              {history.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5 text-sm">
                  <div>
                    <p className="font-semibold text-[#0C241B]">{categoryLabel(item.category_key)}</p>
                    <p className="mt-0.5 text-xs text-[#566B60]">{formatTimestamp(item.created_at)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill tone="coffee" label={formatPercent(item.confidence)} />
                    <StatusPill
                      tone={item.needs_human_review ? "burnt" : "muted"}
                      label={item.needs_human_review ? "Needs review" : "Advisory"}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* Tab 4: Staff Records (hidden from students) */}
      {tab === "staff" && (canRecord || canViewRecovery) ? (
        <div className="space-y-6">
          {canRecord ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <form onSubmit={handleCollectionSubmit} noValidate className="eco-card space-y-4 p-6">
                <div className="flex items-center gap-2 text-base font-bold text-[#0C241B]">
                  <Recycle className="h-4 w-4 text-[#B84E10]" aria-hidden="true" />
                  <h2 className="font-display">Log waste collection</h2>
                </div>
                <p className="text-xs text-[#566B60]">Bulk pickup record (separate from verified recovery).</p>
                <label className="block text-xs font-medium text-[#344A3F]">
                  Category
                  <select
                    value={collectionCategory}
                    onChange={(e) => setCollectionCategory(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                  >
                    {rules.map((r) => (
                      <option key={r.category_key} value={r.category_key}>{r.display_name}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-[#344A3F]">
                  Weight (kg)
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={collectionWeight}
                    onChange={(e) => setCollectionWeight(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-[#344A3F]">
                  Notes
                  <textarea
                    rows={2}
                    value={collectionNotes}
                    onChange={(e) => setCollectionNotes(e.target.value)}
                    className="mt-1 w-full rounded-[8px] border border-[#DCE3DF] bg-white p-3 text-sm text-[#0C241B]"
                  />
                </label>
                {collectionError ? (
                  <p role="alert" className="rounded-[8px] border border-[#F0C29E] bg-[#FFF4EB] px-3 py-2 text-xs text-[#7A3109]">{collectionError}</p>
                ) : null}
                {collectionSuccess ? (
                  <p role="status" className="rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3 py-2 text-xs text-[#143628]">
                    Recorded {collectionSuccess.weight_kg} kg ({categoryLabel(collectionSuccess.category_key)}).
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={collectionSubmitting || rules.length === 0}
                  className="min-h-11 w-full rounded-[10px] bg-[#B84E10] px-4 text-sm font-semibold text-white hover:bg-[#9E3F0B] disabled:opacity-55"
                >
                  {collectionSubmitting ? "Saving…" : "Record collection"}
                </button>
                {sessionCollections.length > 0 ? (
                  <ul className="space-y-1 border-t border-[#EDF1EE] pt-3 text-xs text-[#566B60]">
                    {sessionCollections.map((c) => (
                      <li key={c.id}>{c.weight_kg} kg · {categoryLabel(c.category_key)}</li>
                    ))}
                  </ul>
                ) : null}
              </form>

              <form onSubmit={handleRecoverySubmit} noValidate className="eco-card space-y-4 p-6">
                <div className="flex items-center gap-2 text-base font-bold text-[#0C241B]">
                  <ShieldCheck className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                  <h2 className="font-display">Log recovery record</h2>
                </div>
                <p className="text-xs text-[#566B60]">Verified status requires a stored receipt or evidence key.</p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-medium text-[#344A3F]">
                    Category
                    <select
                      value={recoveryCategory}
                      onChange={(e) => setRecoveryCategory(e.target.value)}
                      className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                    >
                      {rules.map((r) => (
                        <option key={r.category_key} value={r.category_key}>{r.display_name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-[#344A3F]">
                    Weight (kg)
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={recoveryWeight}
                      onChange={(e) => setRecoveryWeight(e.target.value)}
                      className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B] tabular-nums"
                    />
                  </label>
                </div>
                <label className="block text-xs font-medium text-[#344A3F]">
                  Recovery partner
                  <input
                    type="text"
                    value={recoveryPartner}
                    onChange={(e) => setRecoveryPartner(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-medium text-[#344A3F]">
                    Evidence backend
                    <input
                      type="text"
                      placeholder="r2, b2, local"
                      value={evidenceBackend}
                      onChange={(e) => setEvidenceBackend(e.target.value)}
                      className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#344A3F]">
                    Evidence key
                    <input
                      type="text"
                      placeholder="receipt-001.pdf"
                      value={evidenceKey}
                      onChange={(e) => setEvidenceKey(e.target.value)}
                      className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                    />
                  </label>
                </div>
                <label className="block text-xs font-medium text-[#344A3F]">
                  Collection ID (optional UUID)
                  <input
                    type="text"
                    value={recoveryCollectionId}
                    onChange={(e) => setRecoveryCollectionId(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-sm text-[#0C241B]"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-[#344A3F]">
                  <input
                    type="checkbox"
                    checked={markVerified}
                    onChange={(e) => setMarkVerified(e.target.checked)}
                    className="h-4 w-4 accent-[#1B4332]"
                  />
                  Mark as verified (requires evidence key)
                </label>
                {recoveryError ? (
                  <p role="alert" className="rounded-[8px] border border-[#F0C29E] bg-[#FFF4EB] px-3 py-2 text-xs text-[#7A3109]">{recoveryError}</p>
                ) : null}
                {recoverySuccess ? (
                  <p role="status" className="rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3 py-2 text-xs text-[#143628]">
                    {recoverySuccess.verified ? "Verified" : "Unverified"} recovery saved: {recoverySuccess.weight_kg} kg.
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={recoverySubmitting || rules.length === 0}
                  className="min-h-11 w-full rounded-[10px] bg-[#1B4332] px-4 text-sm font-semibold text-white hover:bg-[#143628] disabled:opacity-55"
                >
                  {recoverySubmitting ? "Saving…" : markVerified ? "Record verified recovery" : "Record unverified recovery"}
                </button>
              </form>
            </div>
          ) : null}

          {canViewRecovery ? (
            <section className="eco-card space-y-4 p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#0C241B]">Recovery records</h2>
                <button
                  type="button"
                  onClick={() => setRecoveryHistoryReload((v) => v + 1)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DCE3DF] bg-white px-3 text-xs font-semibold text-[#344A3F]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Refresh
                </button>
              </div>
              {recoveryHistoryLoading ? (
                <p className="text-sm text-[#566B60]">Loading recovery records…</p>
              ) : recoveryHistoryError ? (
                <p role="alert" className="text-xs text-[#7A3109]">{recoveryHistoryError}</p>
              ) : recoveryHistory.length === 0 ? (
                <p className="text-sm text-[#566B60]">No recovery records logged yet.</p>
              ) : (
                <ul className="divide-y divide-[#EDF1EE]">
                  {recoveryHistory.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                      <div>
                        <p className="font-semibold text-[#0C241B]">
                          {item.weight_kg} kg · {categoryLabel(item.category_key)}
                        </p>
                        <p className="text-xs text-[#566B60]">
                          {item.recovery_partner} · {formatTimestamp(item.recovered_at)}
                        </p>
                      </div>
                      <StatusPill
                        tone={item.verified ? "forest" : "burnt"}
                        label={item.verified ? "Verified with evidence" : "Unverified"}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
