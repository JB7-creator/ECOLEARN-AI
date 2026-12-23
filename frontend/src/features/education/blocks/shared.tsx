import type { ReactNode } from "react";

/** Consistent card shell for every interactive lesson block. Light theme,
 *  burnt accent — matches the education workspace conventions. */
export function BlockShell({
  typeLabel,
  title,
  children,
  tone = "forest",
}: {
  typeLabel: string;
  title?: string;
  children: ReactNode;
  tone?: "forest" | "coffee";
}) {
  const headerTone =
    tone === "coffee"
      ? "border-[#DEC8B7] bg-[#FAF5F0] text-[#4A2E1F]"
      : "border-[#C2DACB] bg-[#E8F3EC] text-[#1B4332]";
  return (
    <section className="overflow-hidden rounded-[12px] border border-[#E2E8E4] bg-white shadow-sm">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 ${headerTone}`}
      >
        <span className="text-[11px] font-semibold uppercase tracking-wide">{typeLabel}</span>
        {title ? <span className="text-xs font-semibold">{title}</span> : null}
      </div>
      <div className="space-y-3 px-4 py-4">{children}</div>
    </section>
  );
}

/** Primary action button used inside blocks. */
export function BlockButton({
  children,
  onClick,
  disabled,
  variant = "primary",
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary";
}) {
  const styles =
    variant === "primary"
      ? "bg-[#B84E10] text-white hover:bg-[#9E3F0B]"
      : "border border-[#DCE3DF] bg-white text-[#1B4332] hover:border-[#B84E10]";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${styles}`}
    >
      {children}
    </button>
  );
}

/** Feedback banner inside a block (chosen option, reveal, per-item result). */
export function BlockFeedback({
  tone,
  children,
}: {
  tone: "correct" | "incorrect" | "info";
  children: ReactNode;
}) {
  const styles = {
    correct: "border-[#C2DACB] bg-[#E8F3EC] text-[#143628]",
    incorrect: "border-[#F0C29E] bg-[#FFF4EB] text-[#7A3109]",
    info: "border-[#DEC8B7] bg-[#FAF5F0] text-[#4A2E1F]",
  } as const;
  return (
    <div className={`rounded-[8px] border px-3 py-2.5 text-xs leading-relaxed ${styles[tone]}`}>
      {children}
    </div>
  );
}
