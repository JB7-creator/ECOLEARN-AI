import type { ReactNode } from "react";

/** Shared chrome for the standalone legal pages (reachable pre-auth via #/terms and #/privacy). */

const LAST_UPDATED = "December 2026";

function LegalShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-[#F6F2E8] text-[#0C241B]">
      <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-14">
        <a
          href="/"
          className="inline-flex min-h-10 items-center rounded-[6px] border border-[#C9D0C8] bg-white px-4 text-sm font-semibold text-[#1B4332] transition-colors hover:border-[#1B4332]"
        >
          &larr; Back to EcoLearn AI
        </a>
        <h1 className="mt-8 font-display text-3xl font-bold leading-tight sm:text-4xl">{title}</h1>
        <p className="mt-2 text-xs font-medium text-[#68766B]">
          Mama Ngina University College · EcoLearn AI · Last updated {LAST_UPDATED}
        </p>
        <div className="mt-8 space-y-7 text-[15px] leading-7 text-[#233D2F]">{children}</div>
        <p className="mt-12 rounded-[8px] border border-[#E6C7A8] bg-[#F3E6D5] px-4 py-3 text-xs leading-5 text-[#713514]">
          MVP draft: these documents define EcoLearn AI's intended professional standard. They must be
          reviewed by the institution's legal counsel and the campus data protection officer before
          public launch.
        </p>
      </div>
    </main>
  );
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-display text-lg font-bold text-[#0C241B]">{heading}</h2>
      <div className="mt-2 space-y-2">{children}</div>
    </section>
  );
}

export function TermsOfUsePage() {
  return (
    <LegalShell title="Terms of Use">
      <Section heading="1. About these terms">
        <p>
          EcoLearn AI ("the platform") is operated for Mama Ngina University College ("the
          institution", "MNUC") to support sustainability education, campus waste management,
          resource monitoring, carbon accounting and green challenges. By creating an account or
          using the platform you agree to these Terms of Use.
        </p>
      </Section>

      <Section heading="2. Accounts and roles">
        <p>
          You register with your institutional email address, full name and a password. Every new
          account starts with Student access. Staff roles (educator, waste staff, facilities staff,
          management, administrator) are assigned only by the institution's administrators through
          the platform's audited administrative tools — never by self-selection.
        </p>
        <p>
          You are responsible for keeping your password confidential and for all activity under your
          account. Report suspected unauthorised access to the administrators immediately. Do not
          share your account; the audit trail ties every action to a named person.
        </p>
      </Section>

      <Section heading="3. Acceptable use">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Submit only truthful records. Reported waste recoveries, meter readings and challenge submissions must reflect real campus activity.</li>
          <li>Never attempt to verify your own submissions — the platform blocks self-verification for every role, including administrators.</li>
          <li>Do not upload content you do not have the right to share, and do not upload evidence images that include personal data of others without their consent.</li>
          <li>Do not attempt to access data belonging to other users or institutions, probe or disrupt the service, or circumvent role-based access controls.</li>
          <li>Automated access (scraping, bots) requires prior written permission from the administrators.</li>
        </ul>
      </Section>

      <Section heading="4. Data integrity and synthetic records">
        <p>
          EcoLearn AI distinguishes strictly between verified campus data and simulated records.
          Synthetic or demonstration data is always labelled. Missing measurements are displayed as
          "No data" — never as zero. You agree not to present synthetic or unverified figures as
          official MNUC measurements, in reports or elsewhere.
        </p>
      </Section>

      <Section heading="5. Academic integrity">
        <p>
          Assessments and quizzes are server-graded. Attempting to extract answer keys, share
          answers, or complete assessments on behalf of another learner is a violation of
          institutional academic-integrity rules and these Terms.
        </p>
      </Section>

      <Section heading="6. Suspension and termination">
        <p>
          Administrators may deactivate accounts that violate these Terms or institutional policy.
          Deactivated accounts lose access immediately; their records remain part of the
          institution's audit trail where retention rules apply. You may stop using the platform at
          any time.
        </p>
      </Section>

      <Section heading="7. Availability and changes">
        <p>
          The platform is provided as-is during the MVP phase. Features may change as the service
          develops. We may update these Terms; material changes will be communicated through the
          platform, and continued use after that constitutes acceptance.
        </p>
      </Section>

      <Section heading="8. Liability and governing law">
        <p>
          To the maximum extent permitted by law, the platform is provided without warranties of any
          kind, and the operators are not liable for indirect or consequential losses arising from
          use of the platform. Decisions with regulatory, financial or academic consequences must
          always be validated against source records. These Terms are governed by the laws of Kenya.
        </p>
      </Section>

      <Section heading="9. Contact">
        <p>
          Questions about these Terms: contact the EcoLearn AI administrators through the institution
          (Mama Ngina University College, Nairobi, Kenya).
        </p>
      </Section>
    </LegalShell>
  );
}

export function PrivacyPolicyPage() {
  return (
    <LegalShell title="Privacy Policy">
      <Section heading="1. Who we are">
        <p>
          EcoLearn AI is a sustainability platform operated for Mama Ngina University College
          ("MNUC"). For the purposes of the Kenya Data Protection Act, 2019 ("DPA"), the
          institution is the data controller for personal data processed through the platform, and
          is responsible for registering as a data controller where required.
        </p>
      </Section>

      <Section heading="2. What we collect">
        <ul className="list-disc space-y-1.5 pl-5">
          <li><strong>Account data:</strong> full name, institutional email address, password (stored only as a cryptographic hash by our authentication provider), sign-in method, and the role assigned to you.</li>
          <li><strong>Usage and audit data:</strong> records of actions taken in the platform (e.g. who verified a waste recovery or changed a role), timestamps and request identifiers, kept in an append-only audit log.</li>
          <li><strong>Campus data you contribute:</strong> waste classifications and recovery records, water and electricity meter readings, carbon calculations, challenge submissions, assessment attempts, and evidence files you upload (e.g. a photo of a recycling receipt).</li>
        </ul>
      </Section>

      <Section heading="3. Why we process it (lawful basis)">
        <ul className="list-disc space-y-1.5 pl-5">
          <li><strong>To provide the service you requested</strong> — creating your account, showing your role's workspace, grading assessments (performance of a contract / your consent at registration).</li>
          <li><strong>Legitimate institutional interests</strong> — securing the platform, preventing fraud such as self-verification, and keeping accountable records of sustainability outcomes.</li>
          <li><strong>Consent</strong> — for any optional processing introduced later (e.g. notifications), which we will request explicitly and which you may withdraw.</li>
        </ul>
      </Section>

      <Section heading="4. Where your data lives">
        <p>
          Account credentials are managed by Supabase Auth (EU-hosted infrastructure); platform
          records are stored in the platform's managed PostgreSQL database. Evidence files are kept
          in private, access-controlled storage with signed, expiring links — never public buckets.
          Role-based access controls and row-level security restrict personal and institutional data
          to authorised roles.
        </p>
      </Section>

      <Section heading="5. Sharing">
        <p>
          We do not sell personal data. Data is shared only with service providers necessary to run
          the platform (authentication, database, storage hosting) under confidentiality
          obligations, and with authorised MNUC staff in line with their role. Sustainability
          outcomes may be published in aggregate, institutional-level form that does not identify
          individuals.
        </p>
      </Section>

      <Section heading="6. Retention">
        <p>
          Account data is kept while your account is active. Audit log entries are retained as part
          of the institution's accountability record. Assessment attempts and campus records are
          retained for the academic and reporting periods the institution defines, then deleted or
          anonymised. You may request deletion of your account; records required for institutional
          reporting or audit may be retained where the DPA allows.
        </p>
      </Section>

      <Section heading="7. Your rights under the DPA">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Be informed of how your data is used (this policy).</li>
          <li>Access the personal data we hold about you.</li>
          <li>Request correction of inaccurate data.</li>
          <li>Request deletion of your data, where retention rules permit.</li>
          <li>Object to or restrict processing, and withdraw consent for consent-based processing.</li>
          <li>Lodge a complaint with the Office of the Data Protection Commissioner (Kenya).</li>
        </ul>
        <p>
          Requests go to the EcoLearn AI administrators through the institution. We respond within
          the timelines the DPA requires.
        </p>
      </Section>

      <Section heading="8. Security">
        <p>
          We protect personal data with hashed passwords, asymmetric JWT authentication, enforced
          server-side roles, private storage tiers, transport encryption, append-only audit logs,
          and least-privilege database policies. No system is perfectly secure; if a breach affects
          your rights, we will notify you and the regulator as the DPA requires.
        </p>
      </Section>

      <Section heading="9. Children and students">
        <p>
          The platform is intended for university-college students and staff. If the institution
          extends it to persons under 18, it will obtain verifiable parental/guardian consent as the
          DPA requires before processing their personal data.
        </p>
      </Section>

      <Section heading="10. Changes and contact">
        <p>
          We update this policy as the platform evolves; the date above always reflects the current
          version. Privacy questions: contact the EcoLearn AI administrators or the MNUC data
          protection focal point through the institution.
        </p>
      </Section>
    </LegalShell>
  );
}
