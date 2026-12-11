import { Link } from "react-router-dom";

const APP_URL = "https://planner.dmsinstitute.org";
const EFFECTIVE = "August 9, 2026";

/**
 * Privacy Policy for Google OAuth consent / verification.
 * Describes actual product behavior — no invented compliance claims.
 */
export default function PrivacyPage() {
  return (
    <article className="legal-page">
      <header className="legal-header">
        <p className="legal-brand">
          <Link to="/">DMS Planner</Link>
        </p>
        <h1>Privacy Policy</h1>
        <p className="legal-meta">Effective {EFFECTIVE}</p>
      </header>

      <div className="legal-body">
        <p>
          DMS Planner (“the App”) is a personal planning web application at{" "}
          <a href={APP_URL}>{APP_URL}</a>. This policy explains what information
          we handle when you use the App, including when you sign in with Google
          and sync Google Calendar.
        </p>

        <h2>Who operates this App</h2>
        <p>
          The App is operated by DMS Institute for its planners. Privacy or
          account questions should go to the{" "}
          <strong>User support email</strong> configured on this App’s Google
          Cloud OAuth consent screen (set by the operator of this deployment).
        </p>

        <h2>Information we collect</h2>
        <h3>Account and sign-in</h3>
        <ul>
          <li>
            If you use <strong>Google Sign-In</strong>, we receive your Google
            account email, display name, profile photo URL, and a stable Google
            user id (<code>sub</code>), plus OAuth access and refresh tokens so
            the App can call Google APIs on your behalf.
          </li>
          <li>
            If you use <strong>Local</strong> (this device, no account),
            planning data stays in this browser (IndexedDB) and is not sent to
            the App server.
          </li>
        </ul>

        <h3>Planner data you create</h3>
        <p>
          Content you enter in the App is stored so the product can work —
          including tasks, notes, projects, folders, planning blocks (scheduled
          time), reminders, and optional module data (for example flashcards if
          you enable that module).
        </p>

        <h3>Google Calendar data</h3>
        <p>
          When you connect Google, the App requests Calendar access so it can:
        </p>
        <ul>
          <li>List calendars you can access and sync event details into the App</li>
          <li>
            Create or update events on a dedicated <strong>Planning</strong>{" "}
            calendar used for time blocks you schedule in the App
          </li>
        </ul>
        <p>
          Synced calendar metadata and events (titles, times, locations, meeting
          links, recurrence, and related fields returned by Google) may be stored
          on the App server so Calendar and Planner views work offline of a live
          Google request.
        </p>

        <h3>Technical data</h3>
        <p>
          The App and hosting stack may process standard request logs (IP
          address, user agent, timestamps) and browser storage such as your
          signed-in user id, theme preference, and similar UI settings on this
          device. We do not sell your personal information.
        </p>

        <h2>How we use information</h2>
        <ul>
          <li>To authenticate you and keep you signed in</li>
          <li>To provide tasks, calendar, planner, notes, and related features</li>
          <li>To sync with Google Calendar when you choose to connect it</li>
          <li>To operate, secure, and troubleshoot the service</li>
        </ul>

        <h2>Where data is stored</h2>
        <p>
          Application data for this deployment is stored in a server-side{" "}
          <strong>SQLite</strong> database on the host that runs{" "}
          <a href={APP_URL}>{APP_URL}</a>. Google OAuth tokens for your account
          are stored there so calendar sync can refresh access. Tokens are not
          published in the client; treat the server and its backups as sensitive.
        </p>

        <h2>Sharing</h2>
        <p>
          We do not sell your data. We share data with Google only as needed for
          Sign-In and Calendar APIs you authorize. Hosting, DNS, or CDN
          providers that carry traffic for {APP_URL.replace("https://", "")} may
          process technical connection data as part of delivering the site.
        </p>

        <h2>Your choices</h2>
        <ul>
          <li>
            <strong>Disconnect Google access:</strong> open{" "}
            <a
              href="https://myaccount.google.com/permissions"
              rel="noopener noreferrer"
              target="_blank"
            >
              Google Account → Third-party access
            </a>{" "}
            and remove DMS Planner. You can also sign out of the App from the UI.
          </li>
          <li>
            <strong>Stop syncing:</strong> after revoking Google access, the App
            can no longer refresh Calendar data. Existing copies already stored
            on the server may remain until deleted (see below).
          </li>
          <li>
            <strong>Deletion:</strong> to request deletion of your App account
            and associated planner/calendar copies stored by this deployment,
            contact the operator via the OAuth consent screen User support email.
            You may also delete or edit calendar data in Google Calendar itself.
          </li>
        </ul>

        <h2>Children</h2>
        <p>
          The App is not directed at children under 13, and we do not knowingly
          collect personal information from children under 13.
        </p>

        <h2>Changes</h2>
        <p>
          We may update this policy as the product changes. The effective date at
          the top will change when we do. Continued use after an update means you
          accept the revised policy.
        </p>

        <h2>Contact</h2>
        <p>
          Privacy questions and deletion requests: use the User support email on
          this App’s Google Cloud OAuth consent screen.
        </p>
      </div>

      <footer className="legal-footer">
        <Link to="/">Home</Link>
        <span aria-hidden="true">·</span>
        <Link to="/terms/">Terms of Service</Link>
        <span aria-hidden="true">·</span>
        <Link to="/login">Sign in</Link>
      </footer>
    </article>
  );
}
