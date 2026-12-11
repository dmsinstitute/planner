import { shouldOfferIosInstall, type ClientPlatform } from "../lib/platform";
import { webPushSupported, type WebPushStatus } from "../lib/webPush";

export function ClosedAppPushBanner({
  client,
  status,
  busy,
  onEnable,
}: {
  client: ClientPlatform;
  status: WebPushStatus | null;
  busy: boolean;
  onEnable: () => void;
}) {
  if (!webPushSupported()) return null;
  if (shouldOfferIosInstall(client)) return null;
  if (status === "subscribed" || status === "denied" || status === "unsupported") {
    return null;
  }
  if (typeof Notification !== "undefined" && Notification.permission === "denied") {
    return null;
  }
  if (status === null) return null;

  const iosStandalone =
    (client.platform === "iphone" || client.platform === "ipad") &&
    client.displayMode === "standalone";

  return (
    <aside className="push-enable-banner" role="status">
      <div className="push-enable-banner-body">
        <strong>Closed-app reminders</strong>
        <p>
          {iosStandalone
            ? "Tap Enable so reminders can reach this iPhone/iPad when Planner is closed."
            : "Tap Enable so reminders can reach this phone when Planner is closed."}
        </p>
      </div>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={onEnable}
      >
        {busy ? "Enabling…" : "Enable"}
      </button>
    </aside>
  );
}
