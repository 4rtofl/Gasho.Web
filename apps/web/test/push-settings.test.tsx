// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The settings of notifications: Web Push on this browser (components/push-settings.tsx), and the kinds the home shows
// (HomeNotificationsSection), the Gasho server's.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { NotificationKind } from "@gasho/protocol";
import { PushSettingsSection } from "@/components/push-settings";
import { setSettingsSectionOpen } from "@/lib/settings-sections";
import { HomeNotificationsSection } from "@/views/settings";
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

const server = (homeNotificationKinds?: NotificationKind[]) => ({ version: "1.24.0", update: { canUpdate: false }, homeNotificationKinds });
const on = (name: RegExp) => screen.getByRole("switch", { name }).getAttribute("aria-checked");
/** What the section says beside its heading. */
const summary = () => screen.getByRole("heading", { name: /ホームに出す通知/ }).nextElementSibling?.textContent;

test("the kinds the home shows are sent to the Gasho server as they are turned, and follow those another screen sets", async () => {
  setSettingsSectionOpen("home-notifications", true);
  const user = userEvent.setup();
  const hub = await connectHub({ server: server(["done", "permission", "idle", "error"]) });
  render(<HomeNotificationsSection />);
  expect(summary()).toBe("すべて");
  await user.click(screen.getByRole("switch", { name: /^完了/ }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "homeNotificationKinds.set", kinds: ["permission", "idle", "error"] });
  // Turned before the Gasho server says the first: both are off.
  await user.click(screen.getByRole("switch", { name: /^入力待ち/ }));
  expect(hub.sent.at(-1)).toMatchObject({ type: "homeNotificationKinds.set", kinds: ["permission", "error"] });
  expect([on(/^完了/), on(/^入力待ち/), on(/^エラー/)]).toEqual(["false", "false", "true"]);

  // Another screen turned 確認待ち off as well.
  await hub.say({ type: "server", server: server(["error"]) });
  expect([on(/^完了/), on(/^確認待ち/), on(/^入力待ち/), on(/^エラー/)]).toEqual(["false", "false", "false", "true"]);
  expect(summary()).toBe("エラー");

  // Not changed: it goes back, and says why.
  await user.click(screen.getByRole("switch", { name: /^完了/ }));
  expect(on(/^完了/)).toBe("true");
  await hub.answer({ ok: false, error: "通知の種類の指定が正しくありません。" });
  expect(on(/^完了/)).toBe("false");
  expect(screen.getByText("通知の種類の指定が正しくありません。")).toBeTruthy();
});

test("with a Gasho server that does not keep the kinds the home shows, there is no section", async () => {
  await connectHub({ server: server() });
  render(<HomeNotificationsSection />);
  expect(screen.queryByText("ホームに出す通知")).toBeNull();
});
