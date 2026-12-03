// The settings of Web Push on this browser (components/push-settings.tsx).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PushSettingsSection } from "@/components/push-settings";
import { setSettingsSectionOpen } from "@/lib/settings-sections";
import { connectHub } from "./hub";

const ENDPOINT = "https://push.example/1";
// Any base64url key: the subscription below was made with it.
const KEY = "AAEC";

/** A browser that can be sent notifications, allowed, and subscribed already with ENDPOINT. */
function pushBrowser() {
  const subscription = {
    endpoint: ENDPOINT,
    options: { applicationServerKey: new Uint8Array([0, 1, 2]).buffer },
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: async () => true,
  };
  const registration = { pushManager: { getSubscription: async () => subscription, subscribe: async () => subscription } };
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission: "granted" });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => registration, register: async () => registration },
  });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
});

test("a kind turned off right after another, before the Gasho server says the first, keeps both off", async () => {
  pushBrowser();
  setSettingsSectionOpen("push", true);
  const user = userEvent.setup();
  const hub = await connectHub();
  await hub.say({ type: "push", push: { publicKey: KEY, subscriptions: [{ endpoint: ENDPOINT, kinds: ["done", "permission", "error"] }] } });
  render(<PushSettingsSection />);
  const done = await screen.findByRole("switch", { name: /^完了/ });
  await user.click(done);
  await vi.waitFor(() => expect(hub.sent.at(-1)).toMatchObject({ type: "push.subscribe", kinds: ["permission", "error"] }));
  await user.click(screen.getByRole("switch", { name: /^確認待ち/ }));
  await vi.waitFor(() => expect(hub.sent.filter((m) => m.type === "push.subscribe")).toHaveLength(2));
  expect(hub.sent.at(-1)).toMatchObject({ type: "push.subscribe", kinds: ["error"] });
});
