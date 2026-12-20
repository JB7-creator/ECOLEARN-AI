import { AlertTriangle, Database, Info, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <img
      src="/brand/ecolearn-icon.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="shrink-0 rounded-[6px] object-cover"
    />
  );
}

export function BrandWordmark({
  width = 220,
  tone = "dark",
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
      className={`h-auto max-w-full object-contain ${tone === "light" ? "mix-blend-multiply" : ""} ${className}`}
    />
  );
}

export function SyntheticDataBanner({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-[8px] border border-[#E5884A] bg-[#B84E10] px-4 py-3 text-sm text-white shadow-sm"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FFE3D1]" />
      <div>
        <span className="font-semibold text-white">Simulated data included.</span>{" "}
        Some records shown in this view carry{" "}
        <code className="rounded bg-black/25 px-1.5 py-0.5 text-xs text-[#FFE3D1]">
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
    <div className="flex flex-col items-start justify-center rounded-[8px] border border-dashed border-[#6B4531] bg-[#29170E]/85 px-5 py-7">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
        <Info className="h-4 w-4 text-[#E87A33]" />
        <span>{title}</span>
      </div>
      <p className="max-w-lg text-sm leading-relaxed text-[#EADBD0]">{description}</p>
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
    <div className="mt-4 flex flex-col gap-1 border-t border-white/15 pt-3 text-xs text-[#B7CBC0]">
      <div className="flex items-center gap-1.5 font-medium text-[#FFCAA5]">
        <Database className="h-3.5 w-3.5 shrink-0" />
        <span>Source</span>
      </div>
      <code className="break-words text-[11px] font-medium text-white">{source}</code>
      <div className="pt-0.5">Period: {period}</div>
      <div className="leading-snug text-[#B7CBC0]">Method: {method}</div>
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
    forest: "border-[#2B624A] bg-[#1B4332] text-white",
    coffee: "border-[#6B4531] bg-[#3B2418] text-[#EADBD0]",
    burnt: "border-[#E5884A] bg-[#B84E10] text-white",
    muted: "border-[#2B624A] bg-[#0C241B] text-[#B7CBC0]",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-0.5 text-xs font-semibold ${styles[tone]}`}
    >
      {tone === "forest" ? <ShieldCheck className="h-3 w-3 text-[#FFCAA5]" /> : null}
      {label}
    </span>
  );
}
