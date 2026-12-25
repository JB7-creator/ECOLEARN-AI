import { Award, CheckCircle2, Lock, Printer, ShieldCheck, Sparkles, X } from "lucide-react";
import { useState } from "react";
import type {
  BadgeItem,
  CertificateItem,
  PointLedgerResponse,
  StandingResponse,
} from "../api/challenges";
import { StatusPill } from "./ui";

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-KE", { month: "short", day: "numeric", year: "numeric" });
}

export function CertificatePrintModal({
  certificate,
  recipientName,
  onClose,
}: {
  certificate: CertificateItem;
  recipientName: string;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cert-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label="Close certificate"
        onClick={onClose}
        className="fixed inset-0 bg-[#0B1F17]/55 backdrop-blur-[2px] print:hidden"
      />
      <div className="view-enter relative z-10 w-full max-w-2xl overflow-hidden rounded-[18px] border-2 border-[#1B4332] bg-white shadow-2xl print:max-w-none print:rounded-none print:border print:shadow-none">
        <div className="flex items-center justify-between border-b border-[#E2E8E4] px-6 py-3.5 print:hidden">
          <span className="text-xs font-semibold text-[#566B60]">Digital Certificate</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#B84E10] px-3.5 text-xs font-semibold text-white hover:bg-[#9E3F0B]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-[8px] p-1.5 text-[#566B60] hover:bg-[#F2F6F3]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="bg-[radial-gradient(circle_at_top_left,#F3F8F5_0%,#FFFFFF_55%,#FFF8F2_100%)] p-8 text-center sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#1B4332] text-white shadow-md">
            <Award className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="mt-5 text-xs font-semibold tracking-widest text-[#B84E10]">
            ECOLEARN AI • MAMA NGINA UNIVERSITY COLLEGE
          </p>
          <h2 id="cert-title" className="mt-3 font-display text-3xl font-bold text-[#0C241B]">
            Certificate of Achievement
          </h2>
          <p className="mt-4 text-sm text-[#566B60]">This certifies that</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#1B4332]">
            {recipientName || "EcoLearn Learner"}
          </p>
          <p className="mt-4 text-sm text-[#566B60]">has earned</p>
          <p className="mx-auto mt-1 max-w-md font-display text-xl font-bold text-[#0C241B]">
            {certificate.title}
          </p>

          <div className="mx-auto mt-8 flex max-w-md flex-wrap items-center justify-between gap-3 border-t border-[#D6E0DA] pt-5 text-xs text-[#566B60]">
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#687C71]">
                Issued on
              </span>
              <span className="font-semibold text-[#0C241B]">
                {formatShortDate(certificate.issued_at)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#687C71]">
                Verification code
              </span>
              <code className="rounded bg-[#EDF3EF] px-2 py-0.5 font-semibold text-[#1B4332]">
                {certificate.verification_code}
              </code>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AwardsShowcase({
  standing,
  badges,
  ledger,
  certificates,
  recipientName,
}: {
  standing: StandingResponse | null;
  badges: BadgeItem[];
  ledger: PointLedgerResponse | null;
  certificates: CertificateItem[];
  recipientName: string;
}) {
  const [selectedCert, setSelectedCert] = useState<CertificateItem | null>(null);

  return (
    <div className="space-y-6">
      {/* Standing & Points Breakdown */}
      {standing ? (
        <div className="eco-card grid grid-cols-2 gap-4 bg-[#FAFDFB] p-5 sm:grid-cols-4">
          <div>
            <p className="text-xs font-medium text-[#566B60]">Campus rank</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#0C241B] tabular-nums">
              {standing.rank !== null ? `#${standing.rank}` : "—"}
            </p>
            <p className="text-[11px] text-[#687C71]">
              {standing.total_participants > 0
                ? `of ${standing.total_participants} active`
                : "Earn points to rank"}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#566B60]">Total points</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#B84E10] tabular-nums">
              {standing.total_points} pts
            </p>
            <p className="text-[11px] text-[#687C71]">
              {standing.challenge_points} verified · {standing.quiz_points} quiz
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#566B60]">Badges earned</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#1B4332] tabular-nums">
              {standing.badge_count}
            </p>
            <p className="text-[11px] text-[#687C71]">of {badges.length} available</p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#566B60]">Certificates</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#1B4332] tabular-nums">
              {standing.certificate_count}
            </p>
            <p className="text-[11px] text-[#687C71]">Printable awards</p>
          </div>
        </div>
      ) : null}

      {/* Badges Shelf */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0C241B]">
            Badges &amp; <span className="text-[#B84E10]">milestones</span>
          </h2>
          <p className="text-xs text-[#566B60]">
            Badges unlock automatically as your verified challenge and quiz points grow.
          </p>
        </div>

        {badges.length === 0 ? (
          <div className="eco-card p-5 text-sm text-[#566B60]">No badges configured yet.</div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {badges.map((badge) => (
              <article
                key={badge.id}
                className={`eco-card-interactive flex flex-col justify-between p-5 ${
                  badge.earned ? "border-[#C2DACB] bg-[#F4F9F6]" : "bg-white"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`flex h-11 w-11 items-center justify-center rounded-full ${
                        badge.earned
                          ? "bg-[#1B4332] text-white shadow-sm"
                          : "bg-[#EFF3F0] text-[#7D8F85]"
                      }`}
                    >
                      {badge.earned ? (
                        <Award className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Lock className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <StatusPill
                      tone={badge.earned ? "forest" : "muted"}
                      label={badge.earned ? "Earned" : `${badge.min_points} pts`}
                    />
                  </div>
                  <h3 className="mt-3 font-display text-base font-bold text-[#0C241B]">
                    {badge.title}
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[#566B60]">{badge.description}</p>
                </div>

                <div className="mt-4">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-[#52645A]">
                    <span>
                      {badge.earned
                        ? `Unlocked ${formatShortDate(badge.awarded_at)}`
                        : `${Math.min(badge.current_points, badge.min_points)} / ${badge.min_points} pts`}
                    </span>
                    <span className="tabular-nums">{badge.progress_pct}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#E3EAE5]">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ease-out ${
                        badge.earned ? "bg-[#1B4332]" : "bg-[#B84E10]"
                      }`}
                      style={{ width: `${badge.progress_pct}%` }}
                    />
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Certificates */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0C241B]">
            Digital <span className="text-[#1B4332]">certificates</span>
          </h2>
          <p className="text-xs text-[#566B60]">
            Complete all lessons and pass a topic quiz, or hit 100 / 250 points to unlock printable certificates.
          </p>
        </div>

        {certificates.length === 0 ? (
          <div className="eco-card flex items-center gap-3 border-dashed border-[#CFD9D2] bg-[#F7FAF8] p-5 text-sm text-[#566B60]">
            <Sparkles className="h-5 w-5 shrink-0 text-[#B84E10]" aria-hidden="true" />
            <span>No certificates issued yet. Finish a topic or reach 100 points to earn your first one.</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {certificates.map((cert) => (
              <article
                key={cert.id}
                className="eco-card-interactive flex flex-wrap items-center justify-between gap-4 border-[#C2DACB] bg-white p-5"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#FFF2E8] text-[#B84E10]">
                    <Award className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#0C241B]">{cert.title}</h3>
                    <p className="mt-0.5 text-xs text-[#566B60]">
                      Issued {formatShortDate(cert.issued_at)} ·{" "}
                      <code className="text-[#1B4332]">{cert.verification_code}</code>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCert(cert)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[#1B4332] px-3.5 text-xs font-semibold text-white hover:bg-[#143628]"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  View &amp; print
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Itemized Points Ledger */}
      {ledger ? (
        <section className="eco-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1EE] px-5 py-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#0C241B]">Points history</h2>
              <p className="text-xs text-[#566B60]">
                Staff-verified challenge points and +3 quiz pass points are tracked separately.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <StatusPill tone="forest" label={`${ledger.challenge_points} challenge`} />
              <StatusPill tone="coffee" label={`${ledger.quiz_points} quiz`} />
            </div>
          </div>

          {ledger.items.length === 0 ? (
            <p className="px-5 py-6 text-sm text-[#566B60]">
              No points awarded yet. Pass a topic quiz (+3 pts) or submit a verified challenge.
            </p>
          ) : (
            <ul className="divide-y divide-[#EDF1EE]">
              {ledger.items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.award_kind === "staff_verified" ? (
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[#1B4332]" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#B84E10]" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[#0C241B]">{item.label}</p>
                      <p className="text-xs text-[#687C71]">{formatShortDate(item.created_at)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill
                      tone={item.award_kind === "staff_verified" ? "forest" : "coffee"}
                      label={item.award_kind === "staff_verified" ? "Staff verified" : "Quiz pass"}
                    />
                    <span className="font-display text-sm font-bold text-[#1B4332] tabular-nums">
                      +{item.points}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {selectedCert ? (
        <CertificatePrintModal
          certificate={selectedCert}
          recipientName={recipientName}
          onClose={() => setSelectedCert(null)}
        />
      ) : null}
    </div>
  );
}
