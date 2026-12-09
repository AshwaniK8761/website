/**
 * Public policy pages with their own URLs (QA LEGAL-001): /privacy, /terms, /refund-policy, /contact.
 * Also the "Page not found" view for unknown URLs (QA SEO-001).
 *
 * IMPORTANT for the owner: this text is a plain-language starting point written from how the
 * platform works today. Have it reviewed by a lawyer (DPDP Act 2023, Consumer Protection
 * (E-Commerce) Rules 2020, payment-gateway onboarding) and fill in the company's legal name,
 * registered address and Grievance Officer before launch.
 */
import React from "react";
import { SUPPORT_EMAIL, SITE_NAME, LEGAL_ENTITY, REGISTERED_ADDRESS, GRIEVANCE_OFFICER } from "../config/site";

export type LegalDoc = "privacy" | "terms" | "refund-policy" | "contact" | "not-found";

const UPDATED = "8 December 2026";

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed opacity-90">{children}</div>
    </section>
  );
}

/** LEGAL-001: who runs the platform. Shown only once the owner has set VITE_LEGAL_ENTITY (never invented). */
function Operator() {
  if (!LEGAL_ENTITY) return null;
  return <p>The platform is operated by {LEGAL_ENTITY}{REGISTERED_ADDRESS ? <>, {REGISTERED_ADDRESS}</> : null}.</p>;
}

const Mail = () => <a className="underline text-amber-500" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>;

function Privacy() {
  return (
    <>
      <Section title="1. Who we are">
        <p>{SITE_NAME} is an online platform that connects organisations ("clients") with experienced senior professionals ("experts") for paid advisory sessions and project reviews. This notice explains what personal data we process and why, as required by the Digital Personal Data Protection Act, 2023 (India).</p>
        <Operator />
      </Section>
      <Section title="2. Data we collect">
        <ul className="list-disc pl-5 space-y-1">
          <li>Account data: name, e-mail address, phone number, company, password (stored only as a one-way hash).</li>
          <li>Expert profile and verification data: title, field, experience, rates, biography, photo, and the documents you upload for verification (work-experience certificate, offer/relieving letter, CV).</li>
          <li>When you register, we record the time you accepted the terms and which version you accepted.</li>
          <li>If you subscribe to the newsletter, we store your email address and subscription status. After you request updates, we send a confirmation link. We send updates only after you confirm. You can unsubscribe using the link in a newsletter or contact us for help.</li>
          <li>Booking data: sessions booked, dates, messages and files exchanged in project reviews, ratings and reviews.</li>
          <li>Wallet and transaction records needed to run bookings and payouts.</li>
          <li>Optional analytics, only if you accept analytics cookies.</li>
        </ul>
      </Section>
      <Section title="3. Why we use it">
        <p>To create and secure your account, verify experts, match and schedule sessions, process bookings and payouts, send service e-mails (for example password resets and booking updates), prevent fraud, and meet legal obligations. We do not sell or rent your personal data.</p>
      </Section>
      <Section title="4. Who can see it">
        <p>Clients see an expert's public profile (never their phone number or verification documents). Verification documents are visible only to the expert and to our administrators. Data is stored with our infrastructure providers (Supabase for database and file storage, Vercel for hosting) under contract.</p>
      </Section>
      <Section title="5. How long we keep it">
        <p>For as long as your account is active, and afterwards only as long as needed for legal, tax and dispute-resolution purposes.</p>
      </Section>
      <Section title="6. Your rights">
        <p>You can ask to access, correct or erase your personal data, withdraw consent, or nominate someone to act for you. Write to <Mail />. We will reply within the period required by law.</p>
      </Section>
      <Section title="7. Grievances">
        <p>Complaints about how we handle your data can be sent to our Grievance Officer{GRIEVANCE_OFFICER ? <>, {GRIEVANCE_OFFICER},</> : null} at <Mail />. If you are not satisfied with our answer, you may approach the Data Protection Board of India.</p>
      </Section>
    </>
  );
}

function Terms() {
  return (
    <>
      <Section title="1. The service">
        <Operator />
        <p>{SITE_NAME} lets clients book advisory sessions and project reviews with independent senior experts. Advice given in a session is the expert's own professional opinion. It is not a statutory audit, legal representation or any other regulated service unless agreed separately in writing.</p>
      </Section>
      <Section title="2. Accounts">
        <p>You must give accurate information, keep your password secret, and be at least 18 years old. Experts must upload genuine documents; an expert profile is shown to clients only after our team has verified it.</p>
      </Section>
      <Section title="3. Bookings and payments">
        <p>Prices are shown before you book. The amount is held by the platform until the session or review has taken place, and is then paid out to the expert after the platform fee. Cancellations and refunds follow our <a className="underline text-amber-500" href="/refund-policy">Refund &amp; Cancellation Policy</a>.</p>
        {/* Part C: describes how the wallet works in the code today. Needs the owner's legal review (B1-3). */}
        <p>Money is added to a wallet only through an online payment processed by our payment provider (Razorpay); the wallet balance changes only after the provider confirms the payment. Experts can request a withdrawal of their earned balance; the amount is set aside when the request is made, our team reviews it and pays it to the expert's bank account, and a rejected request is returned to the wallet.</p>
      </Section>
      <Section id="conduct" title="4. Code of conduct">
        <p>Be professional and respectful. Do not share another party's confidential information, do not try to take bookings off the platform to avoid fees, and do not upload unlawful content. We may suspend accounts that break these rules.</p>
      </Section>
      <Section title="5. Liability">
        <p>To the extent the law allows, our total liability for any claim is limited to the fees you paid for the booking concerned.</p>
      </Section>
      <Section title="6. Contact">
        <p>Questions about these terms: <Mail />.</p>
      </Section>
    </>
  );
}

function Refund() {
  return (
    <>
      <Section title="1. Cancelling a session">
        <p>If an expert declines or does not confirm your booking, the full amount is returned to your wallet. If you cancel before the expert has confirmed, the full amount is returned to your wallet.</p>
      </Section>
      <Section title="2. Missed or unsatisfactory sessions">
        <p>If a confirmed session does not take place because of the expert, or you have a complaint about a session, write to <Mail /> within 7 days. We review each case and, where justified, refund the amount to your wallet.</p>
      </Section>
      <Section title="3. Project reviews">
        <p>Project-review fees are held until the deliverables are complete. If the expert does not deliver, the fee is refunded to your wallet.</p>
      </Section>
      <Section title="4. Timelines">
        <p>Wallet refunds are usually credited within 2 working days of approval.</p>
      </Section>
    </>
  );
}

function Contact() {
  return (
    <>
      <Section title="Company details">
        <p>Legal entity: {LEGAL_ENTITY || 'Awaiting publication'}</p>
        <p>Registered address: {REGISTERED_ADDRESS || 'Awaiting publication'}</p>
      </Section>
      <Section title="Customer support">
        <p>E-mail: <Mail /></p>
        <p>We usually reply within one working day.</p>
      </Section>
      <Section title="Grievance Officer">
        <p>{GRIEVANCE_OFFICER || 'Officer name awaiting publication'}</p>
        <p>For data-protection or consumer complaints, write to <Mail /> with the subject "Grievance". We acknowledge complaints within 48 hours.</p>
      </Section>
    </>
  );
}

const TITLES: Record<LegalDoc, string> = {
  privacy: "Privacy Policy",
  terms: "Terms of Service",
  "refund-policy": "Refund & Cancellation Policy",
  contact: "Contact Us",
  "not-found": "Page not found"
};

export function legalTitle(doc: LegalDoc): string {
  return TITLES[doc];
}

export default function LegalPage({ doc, theme = "dark", onHome }: { doc: LegalDoc; theme?: "dark" | "light"; onHome: () => void }) {
  const isLight = theme === "light";
  return (
    <main className={`min-h-screen px-5 sm:px-8 py-16 ${isLight ? "bg-slate-50 text-slate-800" : "bg-[#05080E] text-slate-200"}`}>
      <div className="max-w-3xl mx-auto space-y-8">
        <a href="/" className="text-sm underline text-amber-500">← Back to {SITE_NAME}</a>
        <header className="space-y-1">
          <h1 className="text-3xl font-bold">{TITLES[doc]}</h1>
          {doc !== "not-found" && doc !== "contact" && <p className="text-xs opacity-70">Last updated: {UPDATED}</p>}
        </header>
        {doc === "privacy" && <Privacy />}
        {doc === "terms" && <Terms />}
        {doc === "refund-policy" && <Refund />}
        {doc === "contact" && <Contact />}
        {doc === "not-found" && (
          <div className="space-y-4">
            <p className="text-sm opacity-90">The page you are looking for does not exist or has moved.</p>
            <button type="button" onClick={onHome} className="px-4 py-2 rounded-lg bg-amber-500 text-black text-sm font-semibold">Go to the home page</button>
          </div>
        )}
        {doc !== "not-found" && (
          <nav className="pt-6 border-t border-white/10 flex flex-wrap gap-4 text-xs">
            <a className="underline" href="/privacy">Privacy Policy</a>
            <a className="underline" href="/terms">Terms of Service</a>
            <a className="underline" href="/refund-policy">Refund &amp; Cancellation</a>
            <a className="underline" href="/contact">Contact Us</a>
          </nav>
        )}
      </div>
    </main>
  );
}
