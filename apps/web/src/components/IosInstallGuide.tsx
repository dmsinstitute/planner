import { useState } from "react";
import {
  isIosSafari,
  shouldOfferIosInstall,
  type ClientPlatform,
} from "../lib/platform";

const BANNER_DISMISS_KEY = "dms-ios-install-banner-dismissed";

function deviceLabel(platform: ClientPlatform["platform"]): string {
  return platform === "iphone" ? "iPhone" : "iPad";
}

export function IosInstallSteps({
  platform = "ipad",
}: {
  platform?: "ipad" | "iphone";
}) {
  const label = deviceLabel(platform);
  return (
    <ol className="ios-install-steps">
      <li>
        Tap the <strong>Share</strong> button (square with an arrow)
      </li>
      <li>
        Scroll and tap <strong>Add to Home Screen</strong>
      </li>
      <li>
        Tap <strong>Add</strong> — open Planner from the home icon (no Safari
        URL bar)
      </li>
      <li className="ios-install-steps-note">
        If you do not see Add to Home Screen, scroll the share sheet or use{" "}
        <strong>Edit Actions</strong> to enable it. Use Safari on this {label}
        — Chrome cannot install a real home-screen app the same way.
      </li>
    </ol>
  );
}

/** One-time banner when browsing in Safari on iPad/iPhone (not standalone). */
export function IosInstallBanner({ client }: { client: ClientPlatform }) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(BANNER_DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  if (!shouldOfferIosInstall(client) || dismissed) return null;
  if (client.platform !== "ipad" && client.platform !== "iphone") return null;

  const label = deviceLabel(client.platform);

  function dismiss() {
    try {
      localStorage.setItem(BANNER_DISMISS_KEY, "1");
    } catch {
      /* private mode */
    }
    setDismissed(true);
  }

  return (
    <aside className="ios-install-banner" role="status">
      <div className="ios-install-banner-body">
        <h2 className="ios-install-banner-title">Install on this {label}</h2>
        <p className="ios-install-banner-lead">
          Safari has no Install button. Add Planner to your Home Screen for a
          full-screen Notes studio.
        </p>
        <IosInstallSteps platform={client.platform} />
      </div>
      <button
        type="button"
        className="btn secondary ios-install-banner-dismiss"
        onClick={dismiss}
      >
        Got it
      </button>
    </aside>
  );
}

/** Always-visible Settings card for iOS Safari; optional details for everyone. */
export function PlatformsInstallHelp({ client }: { client: ClientPlatform }) {
  const iosOffer = shouldOfferIosInstall(client);
  const iosPlatform =
    client.platform === "ipad" || client.platform === "iphone"
      ? client.platform
      : null;
  const iosStandalone =
    iosPlatform !== null && client.displayMode === "standalone";
  const iosNonSafari = iosPlatform !== null && !isIosSafari();

  return (
    <div className="platforms-install-help">
      {iosStandalone ? (
        <p className="settings-field-hint">
          You are running from the Home Screen — full-screen mode is on.
        </p>
      ) : null}

      {iosOffer && iosPlatform ? (
        <div className="ios-install-settings-card">
          <h3 className="ios-install-settings-title">
            Install on this {deviceLabel(iosPlatform)}
          </h3>
          <IosInstallSteps platform={iosPlatform} />
        </div>
      ) : null}

      {iosNonSafari ? (
        <p className="settings-field-hint">
          Open this site in <strong>Safari</strong> to Add to Home Screen.
          Other iOS browsers cannot install the PWA the same way.
        </p>
      ) : null}

      <details className="install-howto">
        <summary>How to install on each device</summary>
        <div className="install-howto-body">
          <p>
            <strong>iPad / iPhone (Safari)</strong> — Share → Add to Home
            Screen → Add. That is the Notes studio app.
          </p>
          <p>
            <strong>Android Chrome</strong> — browser menu → Install app / Add
            to Home screen when offered.
          </p>
          <p>
            <strong>Desktop</strong> — use the browser install icon in the
            address bar when available, or keep using the site tab. Ubuntu
            Tauri is the always-on desktop shell.
          </p>
        </div>
      </details>
    </div>
  );
}
