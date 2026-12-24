// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the end-to-end tests of Gasho.Web start and drive: a Gasho server of the test's own (the published gasho-hub,
// gasho.ts), fake or real gasho-daemons (the published gasho-daemon), and the fake gh, npm and claude. It does not import @playwright/test,
// which a test runner may load only once: each repository's tests build their fixtures on it (e2e/tests/fixtures.ts).
export { type BrowserCookie, type DaemonOptions, GashoHub, type HubOptions, RealDaemon, startHub } from "./hub.ts";
export { type Answer, commandResult, delay, FakeDaemon, type FakeDaemonOptions, fakeSession, textEntry, transcriptPage } from "./fake-daemon.ts";
export {
  type AgentRow,
  type ArgPattern,
  catalogAnswer,
  type ClaudeTable,
  type ControlAnswer,
  type FakeAnswer,
  type FakeCall,
  FakeCommand,
  type FakeTable,
  npmLatestAnswer,
} from "./fakes.ts";
export { GASHO_DIR } from "./process.ts";
export { claudePluginDir, type GashoApp, gashoCli, gashoVersion, goHubFrom, installGasho, PINNED_VERSIONS, runsFromClone, runsGo, runsRust, versionAtLeast } from "./gasho.ts";
export { runsWeb } from "./web.ts";
export { WEB_SERVICE_VERSIONS, webServiceProblem } from "./web-service.ts";
export { HUB_PACKAGE, hubInstallAnswer, type HubService, type HubServiceOptions, hubServiceProblem, hubServiceVersions } from "./hub-service.ts";
export { addPlugin, catalogWith, copyTestPlugin, listedPlugin, NEEDS_COMPONENTS, ofComponents, type PluginRelease, pluginsDir, releasePlugin, takesComponents, TEST_PLUGINS, writePlugin } from "./plugins.ts";
