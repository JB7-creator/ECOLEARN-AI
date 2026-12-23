import { Compass, Lightbulb, Quote, TrendingUp } from "lucide-react";
import { useState } from "react";
import type {
  ExplanationCardBlockData,
  MisconceptionCheckBlockData,
  MissionLinkBlockData,
  ReflectionBlockData,
  VisualCardBlockData,
} from "../../../api/education";
import { BlockShell } from "./shared";

export function ExplanationCardBlock({ block }: { block: ExplanationCardBlockData }) {
  return (
    <BlockShell typeLabel="Key idea" title={block.heading} tone="coffee">
      <p className="text-[15px] leading-7 text-[#2E4237]">{block.body}</p>
    </BlockShell>
  );
}

export function VisualCardBlock({ block }: { block: VisualCardBlockData }) {
  return (
    <BlockShell typeLabel="Figure to remember" title={block.heading} tone="coffee">
      <div className="rounded-[10px] border border-[#E5D6C8] bg-[#FAF5F0] px-4 py-4">
        <p className="font-display text-3xl font-bold leading-tight text-[#3B2418] tabular-nums">
          {block.stat}
        </p>
        <p className="mt-1 text-xs font-medium text-[#7A3109]">{block.stat_label}</p>
      </div>
      <p className="text-sm leading-7 text-[#2E4237]">{block.body}</p>
      <p className="flex items-start gap-1.5 text-[11px] leading-5 text-[#566B60]">
        <Quote className="mt-0.5 h-3 w-3 shrink-0 text-[#B84E10]" aria-hidden="true" />
        <span>Source: {block.source}</span>
      </p>
    </BlockShell>
  );
}

export function MisconceptionCheckBlock({ block }: { block: MisconceptionCheckBlockData }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <BlockShell typeLabel="Misconception check" tone="coffee">
      <p className="text-sm font-semibold leading-6 text-[#0C241B]">“{block.claim}”</p>
      {!revealed ? (
        <div>
          <p className="text-xs text-[#566B60]">
            Decide for yourself first, then check the correction.
          </p>
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[#DEC8B7] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#9E3F0B] transition-colors hover:bg-[#FFF4EB]"
          >
            <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
            Reveal correction
          </button>
        </div>
      ) : (
        <div className="rounded-[8px] border border-[#C2DACB] bg-[#E8F3EC] px-3 py-2.5 text-xs leading-relaxed text-[#143628]">
          <p className="font-semibold">Correction</p>
          <p className="mt-1">{block.correction}</p>
        </div>
      )}
    </BlockShell>
  );
}

export function ReflectionBlock({ block }: { block: ReflectionBlockData }) {
  const [notes, setNotes] = useState("");
  return (
    <BlockShell typeLabel="Reflect" tone="coffee">
      <p className="flex items-start gap-2 text-sm leading-6 text-[#0C241B]">
        <Compass className="mt-0.5 h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
        {block.prompt}
      </p>
      <div>
        <label htmlFor={`reflection-${block.prompt.slice(0, 12)}`} className="sr-only">
          Your reflection notes (saved only in your browser, never uploaded)
        </label>
        <textarea
          id={`reflection-${block.prompt.slice(0, 12)}`}
          rows={3}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Write your own reflection… (stays on this device, never uploaded)"
          className="min-h-20 w-full rounded-[8px] border border-[#DCE3DF] bg-white px-3 py-2 text-sm text-[#0C241B] placeholder:text-[#7D8F85] focus:border-[#B84E10] focus:outline-none"
        />
        <p className="mt-1 text-[11px] text-[#687C71]">
          Reflection notes stay in your browser and are never sent to the server or graded.
        </p>
      </div>
    </BlockShell>
  );
}

const DOMAIN_LABELS: Record<MissionLinkBlockData["challenge_domain"], string> = {
  education: "Education challenge",
  waste: "Waste challenge",
  resources: "Resources challenge",
  campaign: "Campaign challenge",
};

export function MissionLinkBlock({ block }: { block: MissionLinkBlockData }) {
  return (
    <BlockShell typeLabel="Take action" title={DOMAIN_LABELS[block.challenge_domain]} tone="forest">
      <p className="flex items-start gap-2 text-sm leading-6 text-[#0C241B]">
        <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
        <span>
          <strong className="font-semibold">{block.title}.</strong> {block.description}
        </span>
      </p>
      <p className="text-[11px] leading-5 text-[#566B60]">
        Open the Challenges workspace to find this mission. Verified participation — never lesson
        reading alone — is what awards points.
      </p>
    </BlockShell>
  );
}
