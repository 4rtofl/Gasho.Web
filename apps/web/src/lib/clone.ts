// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Cloning a GitHub repository onto a working server (repo.clone) and registering it (repo.register), so that the
// sidebar lists it without a session having started there: what the clone dialog (clone-palette.tsx) sends,
// and how it ended.
import type { CommandResult, MachineInfo } from "@gasho/protocol";
import { CLONE_WAIT_MS } from "@/lib/folders";
import { daemonAtLeast } from "@/lib/sessions";
import { getAppState, sendCommand, subscribeAppState } from "@/lib/store";

/** A little longer than the Gasho server waits. */
const REGISTER_WAIT_MS = 20_000;

/** gasho-daemon 0.10.0 clones. */
export const canClone = (m: MachineInfo) => m.connected && daemonAtLeast(m, 0, 10);

/** Why a working server cannot clone now: offline, or its gasho-daemon is older than 0.10.0. */
export const cannotCloneWhy = (m: MachineInfo) => (!m.connected ? "オフライン" : "gasho-daemon が 0.10.0 より古い");

/** Cloned or perhaps cloned, but not known to be registered: nothing is left to do but close. */
export interface Unfinished {
  title: string;
  path: string;
  reason: string;
  hint: string;
}

const REGISTER_HINT = "絞り込みのメニューの「リポジトリを登録・解除…」から、このフォルダーを登録できます。";

/** How a clone ended. */
export type CloneEnd =
  /** Cloned and registered: the repository's folder. */
  | { kind: "done"; path: string }
  /** Not cloned: gasho-daemon's words (gh's). */
  | { kind: "failed"; error: string }
  /** Cloned, but the registration failed: it can be asked again (registerCloned). */
  | { kind: "unregistered"; path: string; reason: string }
  /** The connection was lost while cloning or registering. */
  | { kind: "unfinished"; unfinished: Unfinished; while: "clone" | "register" };

/** The Gasho server tells that a working server has gone before it fails what was waiting for that working server. */
const isGone = (machine: string) => getAppState().machines.find((m) => m.id === machine)?.connected !== true;

/**
 * The answer to a command, or "lost" once the connection to the Gasho server closes: the Gasho server answers on the
 * connection a command came on, so no answer comes after that, though the working server may still carry it out.
 */
function answerUnlessLost(sent: Promise<CommandResult>): Promise<CommandResult | "lost"> {
  return new Promise((resolve) => {
    const stop = subscribeAppState(() => {
      if (getAppState().connected) return;
      stop();
      resolve("lost");
    });
    void sent.then((r) => {
      stop();
      resolve(r);
    });
  });
}

/**
 * Clones `repo` into the folder `name` (absent: the repository's name) inside `parent` on the working server, then
 * registers it; `registering` is called once it is cloned. `target`: where it goes, as far as it is known, for what is
 * said when the connection is lost.
 */
export async function cloneAndRegister(
  machine: string,
  clone: { parent: string; repo: string; name?: string },
  target: string,
  registering: () => void,
): Promise<CloneEnd> {
  const cloned = await answerUnlessLost(sendCommand(machine, { type: "repo.clone", ...clone }, CLONE_WAIT_MS));
  // gasho-daemon goes on cloning without the Gasho server, so a working server that has gone says nothing of the clone.
  const daemonGone = cloned !== "lost" && !cloned.ok && isGone(machine);
  if (cloned === "lost" || daemonGone) {
    return {
      kind: "unfinished",
      unfinished: {
        title: "clone できたか分かりません",
        path: target,
        reason: `clone の途中で${daemonGone ? " working server と Gasho サーバーの" : " Gasho サーバーとの"}接続が切れました。working server では clone が続いていることがあります。`,
        hint: `clone が終わると、このフォルダーができます。${daemonGone ? "working server がつながったら、" : ""}${REGISTER_HINT}`,
      },
      while: "clone",
    };
  }
  if (!cloned.ok || !cloned.path) return { kind: "failed", error: cloned.error ?? "clone できませんでした。" };
  registering();
  return registerCloned(machine, cloned.path);
}

/** Registers the repository cloned into `path` (again, after it failed). */
export async function registerCloned(machine: string, path: string): Promise<CloneEnd> {
  const registered = await answerUnlessLost(sendCommand(machine, { type: "repo.register", path }, REGISTER_WAIT_MS));
  const registerGone = registered !== "lost" && !registered.ok && isGone(machine);
  if (registered === "lost" || registerGone) {
    return {
      kind: "unfinished",
      unfinished: {
        title: "clone できましたが、登録できたか分かりません",
        path,
        reason: `登録の途中で${registerGone ? " working server と Gasho サーバーの" : " Gasho サーバーとの"}接続が切れました。`,
        hint: `サイドバーの一覧に出ないときは、${registerGone ? "working server がつながってから、" : ""}${REGISTER_HINT}`,
      },
      while: "register",
    };
  }
  if (!registered.ok) return { kind: "unregistered", path, reason: registered.error ?? "原因が分かりません。" };
  return { kind: "done", path: registered.path ?? path };
}
