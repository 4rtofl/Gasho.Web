// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Automation, GashoNotification, MachineInfo, NotificationKind, SessionInfo } from "@gasho/protocol";
import {
  forgetStarting,
  isReactionFolder,
  movedSession,
  narrowWorktrees,
  notificationShown,
  type RememberedWorktree,
  rememberedOf,
  rememberStarting,
  repoChoices,
  repoKeyOf,
  sessionDot,
  sessionDotStatus,
  shownSessions,
  shownStatus,
  startingSession,
  reactionRuns,
  tabAfterRemoval,
  unreadOfSession,
  unreadSessions,
  worktreeDot,
  worktreeLastUsed,
  worktreesByLastUse,
  worktreeStatus,
  worktreeTitle,
  workRemovalStops,
} from "../src/lib/sessions.ts";

const session = (sessionId: string, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  sessionId,
  cwd: "/repo",
  status: "idle",
  rcMode: "server",
  prLinks: [],
  managed: true,
  ...extra,
});
const machine = (id: string, sessions: SessionInfo[]): MachineInfo => ({ id, name: id, connected: true, lastSeen: 0, sessions });

test("sessions are grouped by machine and worktree, the worktree used last first, and its tabs in the order they started", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const feat = { path: "/src/app-x", repo: "/src/app", branch: "feat/x" };
  const list = worktreesByLastUse([
    machine("mac", [
      session("a", { cwd: "/src/app/web", worktree: app, startedAt: 20, lastActivityAt: 300 }),
      session("b", { cwd: "/src/app", worktree: app, startedAt: 10, lastActivityAt: 100 }),
      session("c", { cwd: "/src/app-x", worktree: feat, startedAt: 30, lastActivityAt: 400 }),
    ]),
    // The same folder on another working server is another worktree.
    machine("ubuntu", [session("d", { cwd: "/src/app", worktree: app, startedAt: 40, lastActivityAt: 200 })]),
  ]);
  assert.deepEqual(
    list.map((w) => `${w.machine.id} ${w.label}: ${w.sessions.map((s) => s.sessionId).join(",")}`),
    ["mac feat/x: c", "mac main: b,a", "ubuntu main: d"],
  );
});

test("a worktree is named by its branch, else its folder, and its repository by GitHub, else the repository's folder", () => {
  const github = { owner: "4rtofl", name: "Gasho", url: "https://github.com/4rtofl/Gasho" };
  const list = worktreesByLastUse([
    machine("mac", [
      session("gh", { cwd: "/w/gasho", worktree: { path: "/w/gasho", repo: "/w/gasho", branch: "main" }, github, lastActivityAt: 5 }),
      session("detached", { cwd: "/w/lib-old", worktree: { path: "/w/lib-old", repo: "/w/lib.git" }, lastActivityAt: 4 }),
      // A folder that is not in a repository, or a gasho-daemon too old to tell the worktree: the session's folder.
      session("plain", { cwd: "/w/notes", lastActivityAt: 3 }),
      session("rc", { cwd: "/w/other", lastActivityAt: 9, managed: undefined }),
    ]),
  ]);
  assert.deepEqual(
    list.map((w) => [w.label, w.repo]),
    [
      ["main", "Gasho"],
      ["lib-old", "lib"],
      ["notes", undefined],
    ],
  );
  // What plugins get of a worktree (docs/plugins.md, P15), also once its sessions are gone and the sidebar keeps it.
  const [gasho, , notes] = list;
  assert.ok(gasho && notes);
  assert.deepEqual([gasho.branch, gasho.repoFolder, gasho.github], ["main", "/w/gasho", github]);
  assert.deepEqual([notes.branch, notes.repoFolder, notes.github], [undefined, undefined, undefined]);
  const [kept] = worktreesByLastUse([machine("mac", [])], [rememberedOf(gasho)]);
  assert.deepEqual([kept?.branch, kept?.repoFolder, kept?.github], ["main", "/w/gasho", github]);
});

test("a worktree shows the name given to it by its folder, a session's, a registered repository's or a remembered one, and the browser does not keep it", () => {
  const withSession = session("a", { cwd: "/w/a/src", worktree: { path: "/w/a", repo: "/w/repo", branch: "feat/a" } });
  const m: MachineInfo = {
    ...machine("mac", [withSession]),
    repos: [{ path: "/w/repo", worktrees: [{ path: "/w/repo", branch: "main" }, { path: "/w/b", branch: "feat/b" }] }],
    worktreeNames: { "/w/a": "#1 a", "/w/b": "#2 b", "/w/c": "#3 c" },
  };
  const remembered = { machine: "mac", path: "/w/c", label: "feat/c", subfolders: true };
  const list = worktreesByLastUse([m], [remembered]);
  assert.deepEqual(
    list.map((w) => [w.path, worktreeTitle(w), w.label]),
    [
      ["/w/a", "#1 a", "feat/a"],
      ["/w/repo", "main", "main"],
      ["/w/b", "#2 b", "feat/b"],
      ["/w/c", "#3 c", "feat/c"],
    ],
  );
  // Kept by the Gasho server: once taken away there, the branch shows again in every browser.
  assert.equal(rememberedOf(list[0]!).label, "feat/a");
  assert.equal("name" in rememberedOf(list[0]!), false);
});

test("remembered worktrees without sessions come last, once each; the tab after a removed one is the next, else the one before", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const mac = machine("mac", [session("a", { cwd: "/src/app", worktree: app, startedAt: 1 }), session("b", { cwd: "/src/app", worktree: app, startedAt: 2 })]);
  const [live] = worktreesByLastUse([mac]);
  assert.ok(live);
  const gone = { machine: "mac", path: "/src/app-old", label: "feat/old", repo: "app", subfolders: true };
  const list = worktreesByLastUse([mac], [gone, rememberedOf(live), { ...gone, machine: "unregistered" }]);
  assert.deepEqual(
    list.map((w) => `${w.label} ${w.path} ${w.sessions.length}`),
    ["main /src/app 2", "feat/old /src/app-old 0"],
  );

  assert.equal(tabAfterRemoval(live, "a")?.sessionId, "b");
  assert.equal(tabAfterRemoval(live, "b")?.sessionId, "a");
  const [one] = worktreesByLastUse([machine("mac", [session("a")])]);
  assert.ok(one);
  assert.equal(tabAfterRemoval(one, "a"), undefined);
});

test("the sessions open outside Gasho go with the worktree they are in, make no row of their own, and need a process", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const feat = { path: "/src/app-x", repo: "/src/app", branch: "feat/x" };
  const outside = (id: string, extra: Partial<SessionInfo>) => session(id, { managed: undefined, pid: 100, ...extra });
  const mac: MachineInfo = {
    ...machine("mac", [
      session("a", { cwd: "/src/app", worktree: app, lastActivityAt: 1 }),
      outside("o2", { cwd: "/src/app/web", worktree: app, startedAt: 20 }),
      outside("o1", { cwd: "/src/app", worktree: app, startedAt: 10 }),
      // Claude Code runs it in the background, with no process to end.
      outside("bg", { cwd: "/src/app", worktree: app, pid: undefined, kind: "background" }),
      outside("x", { cwd: "/src/app-x", worktree: feat }),
      // In a folder the sidebar has no row for.
      outside("elsewhere", { cwd: "/tmp/scratch" }),
    ]),
    repos: [{ path: "/src/app", worktrees: [{ path: "/src/app", branch: "main" }, { path: "/src/app-x", branch: "feat/x" }] }],
  };
  const list = worktreesByLastUse([mac]);
  assert.deepEqual(
    list.map((w) => `${w.label}: ${w.sessions.map((s) => s.sessionId).join(",")} / ${w.outside.map((s) => s.sessionId).join(",")}`),
    ["main: a / o1,o2", "feat/x:  / x"],
  );
});

test("a chat (profile \"chat\") is in no list: no worktree, no tab, no outside session; the others stay", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const chats = "/home/me/.local/share/gasho/plugins/just-chat/chats";
  const mac = machine("mac", [
    session("a", { cwd: "/src/app", worktree: app, status: "waiting" }),
    session("chat1", { cwd: `${chats}/c1`, profile: "chat", status: "waiting" }),
    // A chat in a worktree's folder is left out of its tabs as well.
    session("chat2", { cwd: "/src/app", worktree: app, profile: "chat" }),
    session("chat3", { cwd: "/src/app", worktree: app, profile: "chat", managed: undefined, pid: 100 }),
  ]);
  assert.deepEqual(
    shownSessions(mac).map((s) => s.sessionId),
    ["a"],
  );
  const list = worktreesByLastUse([mac]);
  assert.deepEqual(
    list.map((w) => `${w.label}: ${w.sessions.map((s) => s.sessionId).join(",")} / ${w.outside.map((s) => s.sessionId).join(",")}`),
    ["main: a / "],
  );
});

test("a Reaction's conversation (automationId) is in no list either", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const mac = machine("mac", [
    session("a", { cwd: "/src/app", worktree: app }),
    session("chat", { cwd: "/src/app", worktree: app, automationId: "x1" }),
    session("outside", { cwd: "/src/app", worktree: app, automationId: "x2", managed: undefined, pid: 100 }),
  ]);
  assert.deepEqual(
    shownSessions(mac).map((s) => s.sessionId),
    ["a"],
  );
  assert.deepEqual(
    worktreesByLastUse([mac]).map((w) => `${w.label}: ${w.sessions.map((s) => s.sessionId).join(",")} / ${w.outside.map((s) => s.sessionId).join(",")}`),
    ["main: a / "],
  );
});

test("a session a Reaction says is its conversation (chatSessionId) is in no list before it says so, nor is a conversation's folder remembered", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const reaction = (id: string, chatSessionId?: string): Automation => ({ id, name: id, enabled: false, draft: true, createdAt: 1, activeSince: 1, chatSessionId });
  const mac: MachineInfo = {
    ...machine("mac", [
      session("a", { cwd: "/src/app", worktree: app }),
      // Listed by gasho-daemon as it makes the Reaction, a moment before it says automationId.
      session("new", { cwd: "/state/reactions/r1" }),
      session("old", { cwd: "/state/reactions/r2", automationId: "r2", managed: undefined, pid: 100 }),
    ]),
    automations: [reaction("r1", "new"), reaction("r2", "old"), reaction("r3")],
  };
  assert.deepEqual(
    shownSessions(mac).map((s) => s.sessionId),
    ["a"],
  );
  const remembered = (path: string): RememberedWorktree => ({ machine: "mac", path, label: path.split("/").at(-1)!, subfolders: false });
  assert.deepEqual(
    worktreesByLastUse(
      [mac],
      [
        // Remembered while its session was listed so: a conversation's folder, one beside it (a Reaction removed),
        // and one named for a Reaction whose conversation is not listed.
        remembered("/state/reactions/r1"),
        remembered("/state/reactions/gone"),
        remembered("/elsewhere/reactions/r3"),
        // A folder of the person's own, which only looks like one.
        remembered("/work/reactions/notes"),
      ],
    ).map((w) => `${w.label}: ${w.sessions.map((s) => s.sessionId).join(",")} / ${w.outside.map((s) => s.sessionId).join(",")}`),
    ["main: a / ", "notes:  / "],
  );
  assert.equal(isReactionFolder(mac, "/state/reactions/r1"), true);
  assert.equal(isReactionFolder(mac, "/src/app"), false);
});

test("a registered repository's other worktrees follow those with sessions, and git's list decides which remembered ones stay", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const mac: MachineInfo = {
    ...machine("mac", [session("a", { cwd: "/src/app", worktree: app, lastActivityAt: 1 }), session("n", { cwd: "/notes", lastActivityAt: 2 })]),
    repos: [
      {
        path: "/src/app",
        github: { owner: "o", name: "app", url: "https://github.com/o/app" },
        worktrees: [
          // Switched since the session's worktree was read.
          { path: "/src/app", branch: "feat/y" },
          { path: "/src/app-x", branch: "feat/x" },
          { path: "/src/app-detached" },
        ],
      },
    ],
  };
  const remembered = [
    // Removed with git since: the repository's list no longer has it.
    { machine: "mac", path: "/src/app-old", label: "feat/old", repo: "app", repoFolder: "/src/app", subfolders: true },
    { machine: "mac", path: "/lib", label: "main", repo: "lib", repoFolder: "/lib", subfolders: true },
  ];
  const list = worktreesByLastUse([mac], remembered);
  assert.deepEqual(
    list.map((w) => `${w.label} ${w.sessions.length}${w.registered ? " registered" : ""}`),
    ["notes 1", "feat/y 1 registered", "feat/x 0 registered", "app-detached 0 registered", "main 0"],
  );
  // What plugins get of them (docs/plugins.md, P15) comes from git's list too.
  assert.deepEqual(
    list.slice(1, 4).map((w) => [w.branch, w.repoFolder, w.github?.name]),
    [
      ["feat/y", "/src/app", undefined],
      ["feat/x", "/src/app", "app"],
      [undefined, "/src/app", "app"],
    ],
  );
  assert.deepEqual(
    repoChoices(list).map((r) => [r.key, r.name]),
    [
      [repoKeyOf(list[1]!), "app"],
      [repoKeyOf(list[4]!), "lib"],
    ],
  );
});

test("a worktree's state is its most pressing session's, unknown offline or without sessions; its last use, its session used last", () => {
  const w = (statuses: SessionInfo["status"][], connected = true) => ({
    machine: { ...machine("mac", []), connected },
    sessions: statuses.map((status, i) => session(`s${i}`, { status, startedAt: i, lastActivityAt: 100 + i })),
  });
  assert.equal(worktreeStatus(w(["idle", "busy"])), "busy");
  assert.equal(worktreeStatus(w(["busy", "waiting", "idle"])), "waiting");
  assert.equal(worktreeStatus(w(["idle"])), "idle");
  assert.equal(worktreeStatus(w(["unknown"])), "unknown");
  assert.equal(worktreeStatus(w([])), "unknown");
  assert.equal(worktreeStatus(w(["waiting"], false)), "unknown");
  assert.equal(worktreeLastUsed(w(["idle", "busy", "idle"])), 102);
  assert.equal(worktreeLastUsed(w([])), undefined);
});

test("the worktrees narrowed to the repositories picked keep their order; none picked keeps them all", () => {
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const machines = [
    machine("mac", [
      session("a", { worktree: app, lastActivityAt: 300 }),
      session("b", { cwd: "/src/lib", worktree: { path: "/src/lib", repo: "/src/lib", branch: "main" }, lastActivityAt: 200 }),
      // Outside a repository: never in a repository picked.
      session("c", { cwd: "/tmp/notes", lastActivityAt: 100 }),
    ]),
  ];
  const all = worktreesByLastUse(machines);
  const choices = repoChoices(all);
  assert.deepEqual(narrowWorktrees(all, []).map((w) => w.path), ["/src/app", "/src/lib", "/tmp/notes"]);
  assert.deepEqual(narrowWorktrees(all, choices.filter((r) => r.name === "lib")).map((w) => w.path), ["/src/lib"]);
  assert.deepEqual(narrowWorktrees([...all].reverse(), choices).map((w) => w.path), ["/src/lib", "/src/app"]);
});

test("a worktree's dot is its most pressing session's, gray without sessions, and a bell while a session of it has an unread notification", () => {
  const note = (machine: string, sessionId: string, read: boolean, kind: NotificationKind = "done"): GashoNotification => ({
    id: `${machine}-${sessionId}-${read}-${kind}`,
    machine,
    sessionId,
    at: 0,
    kind,
    title: "",
    read,
  });
  const app = { path: "/src/app", repo: "/src/app", branch: "main" };
  const lib = { path: "/src/lib", repo: "/src/lib", branch: "main" };
  const mac = machine("mac", [
    session("a", { cwd: "/src/app", worktree: app, status: "idle" }),
    session("b", { cwd: "/src/app", worktree: app, status: "busy" }),
    session("c", { cwd: "/src/lib", worktree: lib, status: "idle" }),
  ]);
  const gone = { machine: "mac", path: "/src/old", label: "feat/old", subfolders: true };
  const dots = (notes: GashoNotification[], machines = [mac], kinds?: NotificationKind[]) => {
    const unread = unreadSessions(notes, kinds);
    return worktreesByLastUse(machines, [gone]).map((w) => `${w.label} ${w.path}: ${worktreeDot(w, unread).status} ${worktreeDot(w, unread).unread}`);
  };

  // A notification read, or one of a session of the same id on another working server, rings no bell.
  assert.deepEqual(dots([note("mac", "a", true), note("ubuntu", "c", false)]), [
    "main /src/app: busy false",
    "main /src/lib: idle false",
    "feat/old /src/old: none false",
  ]);
  assert.deepEqual(dots([note("mac", "a", false)]), [
    "main /src/app: busy true",
    "main /src/lib: idle false",
    "feat/old /src/old: none false",
  ]);
  // Offline, the state cannot be told, but what was not read stays so.
  const offline = { ...mac, connected: false };
  assert.deepEqual(dots([note("mac", "c", false)], [offline]), [
    "main /src/app: unknown false",
    "main /src/lib: unknown true",
    "feat/old /src/old: unknown false",
  ]);
  assert.deepEqual(sessionDot(offline, offline.sessions[2]!, unreadSessions([note("mac", "c", false)], undefined)), { status: "unknown", unread: true });
  // Only the kinds the home shows ring it (4rtofl/Gasho.Epic#165).
  const kindsOff = [note("mac", "a", false), note("mac", "c", false, "error")];
  assert.deepEqual(dots(kindsOff, [mac], ["permission", "error"]), [
    "main /src/app: busy false",
    "main /src/lib: idle true",
    "feat/old /src/old: none false",
  ]);
  // After /clear, what came under the id from before rings the bell of the session it went on as.
  const cleared = machine("mac", [session("a2", { cwd: "/src/app", worktree: app, previousSessionIds: ["a"] })]);
  assert.equal(dots([note("mac", "a", false)], [cleared])[0], "main /src/app: idle true");
});

test("a session idle while work it started runs on in the background shows as working; its own status stays idle", () => {
  const task = { id: "t", kind: "shell", title: "tests" } as const;
  const running = session("a", { status: "idle", background: [task] });
  assert.equal(shownStatus(running), "busy");
  assert.equal(running.status, "idle");
  assert.equal(shownStatus(session("b", { status: "idle" })), "idle");
  assert.equal(shownStatus(session("c", { status: "idle", background: [] })), "idle");
  assert.equal(shownStatus(session("d", { status: "waiting", background: [task] })), "waiting");
  const mac = machine("mac", [running]);
  assert.equal(sessionDot(mac, running, new Set()).status, "busy");
  assert.equal(worktreeStatus({ machine: mac, sessions: [running] }), "busy");
});

test("removing a session stops work while Claude works (also only in the background) or waits for an answer, and drops inputs waiting to be sent", () => {
  const task = { id: "t", kind: "shell", title: "tests" } as const;
  assert.deepEqual(workRemovalStops(session("a", { status: "busy" })), { working: true, pending: 0 });
  assert.deepEqual(workRemovalStops(session("b", { status: "idle", background: [task] })), { working: true, pending: 0 });
  assert.deepEqual(workRemovalStops(session("c", { status: "waiting" })), { working: true, pending: 0 });
  assert.deepEqual(workRemovalStops(session("d", { status: "idle", pendingInputs: 2 })), { working: false, pending: 2 });
  assert.deepEqual(workRemovalStops(session("e", { status: "idle", hibernation: "hibernated" })), { working: false, pending: 0 });
  assert.deepEqual(workRemovalStops(session("f", { status: "unknown" })), { working: false, pending: 0 });
});

test("a page open on an id from before /clear goes to the session that had it; one on a listed or unknown id stays", () => {
  const mac = machine("mac", [session("b", { previousSessionIds: ["a", "c"] }), session("c")]);
  assert.equal(movedSession(mac, "a")?.sessionId, "b");
  // "c" runs again as a session of its own (an earlier conversation opened again): its page stays.
  assert.equal(movedSession(mac, "c"), undefined);
  assert.equal(movedSession(mac, "x"), undefined);
  assert.equal(movedSession(undefined, "a"), undefined);
});

test("a session just started is starting until its working server lists it or 30 s pass; one that ends after being listed is not", () => {
  rememberStarting("mac", "new", 1_000);
  rememberStarting("mac", "late", 1_000);
  assert.equal(startingSession("mac", "new", 2_000), true);
  assert.equal(startingSession("ubuntu", "new", 2_000), false);
  assert.equal(startingSession("mac", "late", 30_999), true);
  assert.equal(startingSession("mac", "late", 31_000), false);
  forgetStarting(machine("mac", [session("new")]));
  assert.equal(startingSession("mac", "new", 2_000), false);
});

test("an open session reads its unread notifications, those under an id it had before /clear too", () => {
  const note = (id: string, machine: string, sessionId: string, read = false): GashoNotification => ({ id, machine, sessionId, at: 0, kind: "done", title: "", read });
  const machines = [machine("mac", [session("b", { previousSessionIds: ["a"] }), session("c")])];
  const notes = [note("1", "mac", "a"), note("2", "mac", "b"), note("3", "mac", "b", true), note("4", "mac", "c"), note("5", "ubuntu", "a")];
  assert.deepEqual(unreadOfSession(notes, machines, "mac", "b").map((n) => n.id), ["1", "2"]);
  // Open on an id no session lists (the page has not gone on to the new id yet): those under that id.
  assert.deepEqual(unreadOfSession(notes, machines, "mac", "a").map((n) => n.id), ["1"]);
});

test("the home shows the notifications of the kinds turned on there, all until they are told, and none of a session started elsewhere", () => {
  const note = (id: string, sessionId: string, kind: NotificationKind): GashoNotification => ({ id, machine: "mac", sessionId, at: 0, kind, title: "", read: false });
  const machines = [machine("mac", [session("a"), session("out", { managed: false })])];
  const notes = [note("1", "a", "done"), note("2", "a", "permission"), note("3", "a", "error"), note("4", "out", "error")];
  const shown = (kinds: NotificationKind[] | undefined) => notes.filter((n) => notificationShown(n, machines, kinds)).map((n) => n.id);
  assert.deepEqual(shown(undefined), ["1", "2", "3"]);
  assert.deepEqual(shown(["permission", "error"]), ["2", "3"]);
  assert.deepEqual(shown([]), []);
});

test("a hibernated session has the dot of an idle one, and so has its worktree; one coming back works", () => {
  const worktree = { path: "/repo", repo: "/repo", branch: "main" };
  const asleep = session("s1", { hibernation: "hibernated", worktree });
  const back = session("s2", { hibernation: "resuming", worktree });
  const m = machine("m1", [asleep, back]);
  assert.equal(sessionDot(m, asleep, new Set()).status, "idle");
  assert.equal(sessionDot(m, back, new Set()).status, "busy");
  assert.equal(sessionDot({ ...m, connected: false }, asleep, new Set()).status, "unknown");
  assert.equal(worktreeDot({ machine: m, sessions: [asleep] } as never, new Set()).status, "idle");
});

test("a session whose background work runs on is shown as working, unless it is hibernated", () => {
  const session = (extra: Partial<SessionInfo>) => ({ status: "idle", background: [{}], ...extra }) as SessionInfo;
  const asleep = session({ hibernation: "hibernated" });
  assert.equal(sessionDotStatus(session({})), "busy");
  assert.equal(sessionDotStatus(asleep), "idle");
  // Over a session and on the home page (StatusBadge), and for its worktree.
  assert.equal(shownStatus(asleep), "idle");
  assert.equal(worktreeStatus({ machine: machine("m1", [asleep]), sessions: [asleep] }), "idle");
});

test("the sessions a Reaction started, the latest first; after one is removed, the tab of another opens, and a person's after a person's", () => {
  const at = (id: string, startedAt: number, extra: Partial<SessionInfo> = {}) => session(id, { cwd: "/src/app", startedAt, ...extra });
  const run = { reactionId: "review" };
  const [w] = worktreesByLastUse([machine("mac", [at("a", 1), at("r1", 2, run), at("b", 3), at("r2", 4, { ...run, pinned: true }), at("forked", 5, { launchedBy: { sessionId: "r1", cwd: "/src/app" } })])]);
  assert.ok(w);
  assert.deepEqual(reactionRuns(w).map((s) => s.sessionId), ["r2", "r1"]);
  assert.equal(tabAfterRemoval(w, "r1")?.sessionId, "r2");
  assert.equal(tabAfterRemoval(w, "r2")?.sessionId, "r1");
  assert.equal(tabAfterRemoval(w, "a")?.sessionId, "b");
  assert.equal(tabAfterRemoval(w, "forked")?.sessionId, "b");
  // The last of its kind: one of the others.
  const [last] = worktreesByLastUse([machine("mac", [at("a", 1), at("r1", 2, run)])]);
  assert.ok(last);
  assert.equal(tabAfterRemoval(last, "r1")?.sessionId, "a");
  assert.equal(tabAfterRemoval(last, "a")?.sessionId, "r1");
});
