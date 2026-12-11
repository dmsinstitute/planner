import { Link } from "react-router-dom";

const APP_URL = "https://planner.dmsinstitute.org";
const EFFECTIVE = "August 9, 2026";

/**
 * Terms of Service for Google OAuth consent / verification.
 * Plain-language product terms — not a substitute for legal counsel.
 */
export default function TermsPage() {
  return (
    <article className="legal-page">
      <header className="legal-header">
        <p className="legal-brand">
          <Link to="/">DMS Planner</Link>
        </p>
        <h1>Terms of Service</h1>
        <p className="legal-meta">Effective {EFFECTIVE}</p>
      </header>

      <div className="legal-body">
        <p>
          These terms govern your use of DMS Planner at{" "}
          <a href={APP_URL}>{APP_URL}</a> (the “App”), operated by DMS Institute
          for personal planning.
        </p>

        <h2>The service</h2>
        <p>
          The App helps you manage tasks, view calendars, schedule planning
          blocks, and keep related notes. Optional modules may be enabled in
          Settings. Features may change as the product evolves.
        </p>

        <h2>Accounts</h2>
        <p>
          You may sign in with Google or, where enabled, a local development
          account. You are responsible for activity under your account and for
          keeping access to your Google account secure. Do not share credentials
          or API tokens.
        </p>

        <h2>Google services</h2>
        <p>
          If you connect Google, you authorize the App to access Google account
          profile information and Google Calendar as described during the OAuth
          consent flow and in our{" "}
          <Link to="/privacy/">Privacy Policy</Link>. Your use of Google is also
          subject to Google’s own terms and policies. You can revoke access at
          any time in your Google Account permissions.
        </p>

        <h2>Your content</h2>
        <p>
          You retain ownership of content you create in the App (tasks, notes,
          events you author, and similar). You grant the operator a limited
          license to store and process that content solely to provide the App to
          you. Do not upload unlawful, harmful, or infringing material.
        </p>

        <h2>Acceptable use</h2>
        <p>You agree not to:</p>
        <ul>
          <li>Abuse, disrupt, or attempt unauthorized access to the App or its hosts</li>
          <li>Use the App to violate law or others’ rights</li>
          <li>Reverse engineer or overload the service except as allowed by law</li>
          <li>Misrepresent your identity when using Google Sign-In</li>
        </ul>

        <h2>Availability and data</h2>
        <p>
          The App is provided as-is for planning use. We aim for reliable uptime
          but do not guarantee uninterrupted service. Data is stored in a
          server-side database for this deployment; you should not treat the App
          as your only backup of important information. Export or copy critical
          data elsewhere when you need durable archives.
        </p>

        <h2>Disclaimer of warranties</h2>
        <p>
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, THE APP IS PROVIDED “AS IS”
          WITHOUT WARRANTIES OF ANY KIND, WHETHER EXPRESS OR IMPLIED, INCLUDING
          MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND
          NON-INFRINGEMENT. We do not warrant that the App will be error-free or
          that calendar sync will always match Google perfectly.
        </p>

        <h2>Limitation of liability</h2>
        <p>
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, DMS INSTITUTE AND OPERATORS OF
          THIS DEPLOYMENT ARE NOT LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL,
          CONSEQUENTIAL, OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, DATA, OR
          GOODWILL, ARISING FROM YOUR USE OF THE APP. OUR TOTAL LIABILITY FOR
          CLAIMS RELATING TO THE APP IS LIMITED TO THE GREATER OF (A) AMOUNTS
          YOU PAID US TO USE THE APP IN THE TWELVE MONTHS BEFORE THE CLAIM (IF
          ANY) OR (B) ZERO IF THE APP IS PROVIDED WITHOUT CHARGE.
        </p>

        <h2>Termination</h2>
        <p>
          You may stop using the App at any time and revoke Google access. We may
          suspend or terminate access if these terms are violated or if we must
          for security or operational reasons. Provisions that by nature should
          survive (including disclaimers and limitations) will survive
          termination.
        </p>

        <h2>Changes</h2>
        <p>
          We may update these terms. The effective date above will change when we
          do. Continued use after changes constitutes acceptance.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about these terms: use the User support email listed on this
          App’s Google Cloud OAuth consent screen.
        </p>
      </div>

      <footer className="legal-footer">
        <Link to="/">Home</Link>
        <span aria-hidden="true">·</span>
        <Link to="/privacy/">Privacy Policy</Link>
        <span aria-hidden="true">·</span>
        <Link to="/login">Sign in</Link>
      </footer>
    </article>
  );
}
