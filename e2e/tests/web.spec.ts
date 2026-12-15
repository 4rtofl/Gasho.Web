// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// gasho-web beside gasho-hub (harness/web.ts): the screen is served by gasho-web and connects to gasho-hub on its own
// port (/web/config.json), and gasho-web's /web/update answers the browser gasho-hub knows (its cookie, passed to
// gasho-hub's /api/me). Run when gasho-web serves the screen: with the Go gasho-hub, or GASHO_E2E_WEB=on.
import { runsWeb } from "../harness/index.ts";
import { expect, test } from "./fixtures.ts";

test.skip(!runsWeb(), "gasho-web を立てないとき（公開済みの TypeScript 版の gasho-hub が画面を配る）は、分けて立てた形を試さない");

test("画面は gasho-web が配り、gasho-hub へ直接つないでホームを出す", async ({ page, hub }) => {
  expect(hub.screenUrl).not.toBe(hub.url);
  const config = await (await fetch(`${hub.screenUrl}/web/config.json`)).json();
  expect(config).toMatchObject({ hub: hub.url });
  // The API the page uses goes to gasho-hub, from the page of gasho-web's origin (CORS).
  const me = page.waitForResponse((res) => res.url() === `${hub.url}/api/me`);
  await page.goto("/");
  expect((await me).status()).toBe(200);
  expect(new URL(page.url()).origin).toBe(hub.screenUrl);
  await expect(page.getByRole("heading", { name: "ホーム", exact: true })).toBeVisible();
  // gasho-hub's paths asked of gasho-web: not served, and where gasho-hub is.
  const res = await fetch(`${hub.screenUrl}/api/health`);
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "this is gasho-web", hub: hub.url });
});

test("/web/update は gasho-hub に登録したブラウザーにだけ答える", async ({ page, hub }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "ホーム", exact: true })).toBeVisible();
  // As the screen asks it: the page's cookie, from its own origin.
  const asked = await page.evaluate(async () => {
    const res = await fetch("/web/update", { credentials: "same-origin" });
    return { status: res.status, body: (await res.json()) as { command?: string } };
  });
  expect(asked.status).toBe(200);
  // Run from go/ by the test, not installed: it cannot update itself, and says how to install it.
  expect(asked.body).toMatchObject({ canUpdate: false, hubProtocol: expect.any(Number) });
  expect(asked.body.command).toMatch(/install\.sh \| sh$/);
  // A browser gasho-hub does not know.
  expect((await fetch(`${hub.screenUrl}/web/update`)).status).toBe(401);
  expect((await fetch(`${hub.screenUrl}/web/update`, { headers: { cookie: "gasho_device=unknown" } })).status).toBe(401);
});
