import {
  AlertTriangle,
  Bot,
  Database,
  Gauge,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { ReactNode } from "react";
import { formatNairobiDateTime } from "../lib/nairobi";
import type { RateLimitInfo } from "../api/ai";

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <img
      src="/brand/ecolearn-icon.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="shrink-0 rounded-[8px] object-cover"
    />
  );
}

export function BrandWordmark({
  width = 210,
  tone = "light",
  className = "",
}: {
  width?: number;
  tone?: "dark" | "light";
  className?: string;
}) {
  return (
    <img
      src={tone === "light" ? "/brand/ecolearn-wordmark-light.png" : "/brand/ecolearn-wordmark.png"}
      alt="EcoLearn AI — Learn. Measure. Improve."
      width={width}
      className={`h-auto max-w-full object-contain ${className}`}
    />
  );
}

export function SyntheticDataBanner({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-[10px] border border-[#E6B993] bg-[#FFF4EB] px-4 py-3 text-sm text-[#5B290F]"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
      <div>
        <span className="font-semibold text-[#3B2418]">Simulated data included.</span>{" "}
        Some records shown in this view carry{" "}
        <code className="rounded bg-[#F4DFCE] px-1.5 py-0.5 text-xs font-medium text-[#7A3109]">
          synthetic_demo
        </code>{" "}
        tags and must not be reported as verified Mama Ngina University College measurements.
      </div>
    </div>
  );
}

export function EmptyDataState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start justify-center rounded-[12px] border border-dashed border-[#CFD9D2] bg-[#F7FAF8] px-6 py-8">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#0C241B]">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#FFF2E8] text-[#B84E10]">
          <Info className="h-4 w-4" aria-hidden="true" />
        </span>
        <span>{title}</span>
      </div>
      <p className="max-w-lg text-sm leading-relaxed text-[#52645A]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function TraceabilityLine({
  source,
  period,
  method,
}: {
  source: string;
  period: string;
  method: string;
}) {
  return (
    <div className="mt-4 flex flex-col gap-1 border-t border-[#E6ECE8] pt-3 text-[11px] leading-relaxed text-[#566B60]">
      <div className="flex items-center gap-1.5 font-semibold text-[#3B2418]">
        <Database className="h-3 w-3 shrink-0 text-[#B84E10]" aria-hidden="true" />
        <span>Source traceability</span>
      </div>
      <code className="break-words rounded bg-[#F3F6F4] px-1.5 py-0.5 text-[10.5px] font-medium text-[#0C241B]">
        {source}
      </code>
      <div className="pt-0.5">
        <span className="font-medium text-[#344A3F]">Period:</span> {period}
      </div>
      <div>
        <span className="font-medium text-[#344A3F]">Method:</span> {method}
      </div>
    </div>
  );
}

export function StatusPill({
  tone,
  label,
}: {
  tone: "forest" | "coffee" | "burnt" | "muted";
  label: string;
}) {
  const styles: Record<typeof tone, string> = {
    forest: "border-[#C2DACB] bg-[#E8F3EC] text-[#143628]",
    coffee: "border-[#DEC8B7] bg-[#FAF3ED] text-[#4A2E1F]",
    burnt: "border-[#F0C29E] bg-[#FFF2E8] text-[#9E3F0B]",
    muted: "border-[#DCE3DF] bg-[#F2F5F3] text-[#4A5E53]",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles[tone]}`}
    >
      {tone === "forest" ? <ShieldCheck className="h-3 w-3 text-[#1B4332]" aria-hidden="true" /> : null}
      {label}
    </span>
  );
}

export function PageBanner({
  eyebrow,
  title,
  accentWord,
  description,
  imageSrc,
  imageAlt,
  caption,
  children,
}: {
  eyebrow?: string;
  title: string;
  accentWord?: string;
  description: string;
  imageSrc: string;
  imageAlt: string;
  caption?: string;
  children?: ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-[16px] bg-[#0B1F17] text-white shadow-[0_14px_34px_-18px_rgba(11,31,23,0.48)]">
      {/* Full-bleed authentic background photograph — crisp and unobstructed on the right */}
      <img
        src={imageSrc}
        alt={imageAlt}
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 hover:scale-[1.02]"
      />
      {/* Scrim ONLY behind the left text column — smoothly opens to pure daylight photo on the right */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(90deg,rgba(11,31,23,0.92)_0%,rgba(11,31,23,0.82)_34%,rgba(11,31,23,0.38)_54%,rgba(11,31,23,0.06)_72%,transparent_100%)] max-md:bg-[linear-gradient(180deg,rgba(11,31,23,0.88)_0%,rgba(11,31,23,0.68)_62%,rgba(11,31,23,0.28)_100%)]"
      />
      <div className="relative z-10 flex min-h-[210px] flex-col justify-center gap-3 px-6 py-7 sm:min-h-[228px] sm:px-9 sm:py-9">
        <div className="max-w-xl">
          {eyebrow ? (
            <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-[#0B1F17]/55 px-3 py-1 text-xs font-medium text-[#E8F1EC] backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E87A33]" aria-hidden="true" />
              {eyebrow}
            </p>
          ) : null}
          <h1 className="mt-3 font-display text-2xl font-bold leading-tight text-white sm:text-3xl lg:text-[2.25rem]">
            {title}
            {accentWord ? (
              <>
                {" "}
                <span className="text-[#E87A33]">{accentWord}</span>
              </>
            ) : null}
          </h1>
          <p className="mt-2 max-w-md text-sm leading-6 text-white/90 sm:text-[15px]">
            {description}
          </p>
        </div>
        {children ? <div className="pt-1">{children}</div> : null}
      </div>

      {caption ? (
        <span className="pointer-events-none absolute bottom-3.5 right-4 z-10 hidden items-center gap-1.5 rounded-full border border-white/25 bg-[#0B1F17]/55 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-sm sm:inline-flex">
          {caption}
        </span>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shared AI request states: loading / unavailable / daily limit (429).  */
/* Honest by construction: the limit state only ever shows numbers the   */
/* backend sent (used/limit/reset_at) — never locally computed values.   */
/* ------------------------------------------------------------------ */

export function AiStateCard({
  state,
  label,
  loadingLabel,
  unavailableMessage,
  rateLimit,
  onRetry,
  retryLabel = "Try again",
}: {
  state: "loading" | "unavailable" | "limited";
  label: string;
  loadingLabel?: string;
  unavailableMessage?: string | null;
  rateLimit?: RateLimitInfo | null;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  if (state === "loading") {
    return (
      <div
        role="status"
        aria-busy="true"
        className="flex items-center gap-2.5 rounded-[10px] border border-[#E2E8E4] bg-[#F7F9F8] px-4 py-4 text-sm text-[#566B60]"
      >
        <Loader2 className="h-4 w-4 animate-spin text-[#B84E10]" aria-hidden="true" />
        <span>{loadingLabel ?? `Asking the AI ${label}…`}</span>
      </div>
    );
  }

  if (state === "limited") {
    return (
      <div
        role="alert"
        className="rounded-[10px] border border-[#F0C29E] bg-[#FFF4EB] px-4 py-3.5 text-sm text-[#7A3109]"
      >
        <div className="flex items-center gap-2 font-semibold text-[#3B2418]">
          <Gauge className="h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
          <span>Daily AI limit reached</span>
        </div>
        {rateLimit ? (
          <p className="mt-1.5 tabular-nums">
            Used {rateLimit.used} of {rateLimit.limit} AI requests today.
            {rateLimit.reset_at
              ? ` Resets ${formatNairobiDateTime(rateLimit.reset_at)} (Africa/Nairobi).`
              : ""}
          </p>
        ) : (
          <p className="mt-1.5">
            Your daily AI request quota is exhausted. The API response did not include quota
            numbers, so none are shown.
          </p>
        )}
        <p className="mt-1 text-xs text-[#9E3F0B]">
          Quota resets on the Africa/Nairobi calendar day. Every non-AI feature keeps working.
        </p>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2.5 inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#F0C29E] bg-white px-3 py-1 text-xs font-semibold text-[#9E3F0B] transition-colors hover:bg-[#FFF8F2]"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            {retryLabel}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      role="status"
      className="rounded-[10px] border border-[#DEC8B7] bg-[#FAF5F0] px-4 py-3.5 text-sm text-[#4A2E1F]"
    >
      <div className="flex items-center gap-2 font-semibold text-[#3B2418]">
        <Bot className="h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
        <span>AI {label} unavailable right now</span>
      </div>
      <p className="mt-1 leading-relaxed">
        {unavailableMessage ??
          "No AI provider responded, so nothing is shown rather than an invented answer. Any deterministic fallback the API returns is labelled as such."}
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-2.5 inline-flex min-h-8 items-center gap-1.5 rounded-[7px] border border-[#DCE3DF] bg-white px-3 py-1 text-xs font-semibold text-[#344A3F] transition-colors hover:border-[#B84E10]"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

/** Inline note for missing data the backend explicitly flagged. */
export function MissingDataNote({ note }: { note: string }) {
  return (
    <p className="mt-2 flex items-start gap-1.5 rounded-[7px] border border-dashed border-[#DEC8B7] bg-[#FAF5F0] px-2.5 py-1.5 text-[11px] leading-5 text-[#7A3109]">
      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#B84E10]" aria-hidden="true" />
      <span>{note}</span>
    </p>
  );
}
