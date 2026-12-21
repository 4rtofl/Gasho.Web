// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The Beta features (4rtofl/Gasho.Epic#262) as the screen sees them: the ones this screen knows, which it says to the
// Gasho server when it connects (features: beta), and the words the 「Beta 機能」 screen shows for what the Gasho server
// tells of them (docs/beta-features.md of 4rtofl/Gasho.Hub). Whether a feature is enabled is the Gasho server's to
// decide: useBetaFeature (store.ts) only reads it.
import type { BetaFeature, BetaInfo, BetaMissing, BetaPart } from "@gasho/protocol";

/**
 * The ids of the Beta features this screen knows: what it says to the Gasho server. A feature whose code is in the
 * screen is listed here, and its code asks useBetaFeature whether it is enabled. qwen-code (4rtofl/Gasho.Epic#793) has
 * no such code: gasho-daemon reports and launches Qwen Code only while it is enabled, and the screen shows what it
 * reports.
 */
export const BETA_FEATURES: readonly string[] = ["sidebar-items", "unified-accounts", "prompt-tools", "worktree-remove-background", "session-tab-pin", "qwen-code", "senju", "reactions", "reply-data-table", "scheduled-messages", "session-account-switch", "tab-question-bubble", "chat-attachments", "ctrl-enter-send", "antigravity-usage", "model-catalog", "cvp-model-label", "wasm-plugins"];

/**
 * The sidebar's items in the order set on the settings screen, and the plugins' items put away in 「その他のツール」
 * (4rtofl/Gasho.Epic#768, lib/sidebar-items.ts).
 */
export const SIDEBAR_ITEMS = "sidebar-items";

/**
 * The accounts as one list for each working server, Antigravity's and the API connections among them, added from its
 * + by a dialog for each kind, and Antigravity's own mark in its colors (4rtofl/Gasho.Epic#777).
 */
export const UNIFIED_ACCOUNTS = "unified-accounts";

/**
 * The button of tools beside the effort level in a session's chat box, which turns ultracode and fast mode on and off
 * (4rtofl/Gasho.Epic#780). Off: ultracode stays in the effort menu, and fast mode is not offered.
 */
export const PROMPT_TOOLS = "prompt-tools";

/**
 * The sidebar's menu removes a worktree in the background (4rtofl/Gasho.Epic#804): its dialog closes once 「削除する」
 * is pressed, and its row says 「削除中」 until gasho-daemon answers. Off: the dialog stays open until then.
 */
export const WORKTREE_REMOVE_BACKGROUND = "worktree-remove-background";

/**
 * The screens of Senjus (gasho-senju, 4rtofl/Gasho.Epic#782): the questions of a session's screen tools, a session's
 * grants of them on its card, and each Senju on the 端末 screen with its policy. Off: none of them is shown.
 */
export const SENJU = "senju";

/**
 * Pinning a session's tab from its menu (4rtofl/Gasho.Epic#800): pinned tabs come first, with their status and agent
 * only, and without their "×". gasho-daemon keeps which are pinned, the same for every screen.
 */
export const SESSION_TAB_PIN = "session-tab-pin";

/**
 * The automations as Reactions (4rtofl/Gasho.Epic#823): the sidebar's AvatarStack of them in place of its item
 * 「自動処理」, and the Reactions screen, a list and the conversation of each, where what it does is decided and what it
 * did is posted. Off, and with a gasho-daemon that does not tell canReactions: the item 「自動処理」 and its screen.
 */
export const REACTIONS = "reactions";

/**
 * 「アカウントを切り替え」 in a session's "＋" menu (4rtofl/Gasho.Epic#994): gasho-daemon hibernates a session of Claude
 * Code and wakes it with another account, on the same conversation (components/switch-account.tsx). Off: no such item.
 */
export const SESSION_ACCOUNT_SWITCH = "session-account-switch";

/**
 * The table of a reply's figures (4rtofl/Gasho.Epic#851): a gasho-ui block of component data-table is EasyUI's
 * DataTable, sorted, searched and shown 20 rows at a time. Off: such a block is one that cannot be read. Its id is
 * REPLY_DATA_TABLE of lib/reply-visuals/spec.ts, which check.ts reads too.
 */
export { REPLY_DATA_TABLE } from "./reply-visuals/spec.ts";

/**
 * 「Ctrl+Enter で送信する」 in the settings' 「一般」 (4rtofl/Gasho.Epic#1035, lib/ctrl-enter-send.ts): on, Enter adds a
 * line in the chat box and Ctrl+Enter (⌘+Enter) sends. Off: neither the category 「一般」 nor the setting is shown.
 */
export const CTRL_ENTER_SEND = "ctrl-enter-send";

/**
 * Messages sent at a time chosen from the chat box's ＋ (4rtofl/Gasho.Epic#849): gasho-daemon keeps them and sends
 * them then, also while no screen is open. Off, and with a gasho-daemon that does not tell canScheduleMessages: ＋ has
 * no 「メッセージを予約」.
 */
export const SCHEDULED_MESSAGES = "scheduled-messages";

/**
 * The bubble 「✋質問」 under a session's tab, for 5 seconds, when the session comes to wait for an answer: a question of
 * Claude's or a permission it asks for (4rtofl/Gasho.Epic#958, components/question-bubble). Off: only its dot tells.
 */
export const TAB_QUESTION_BUBBLE = "tab-question-bubble";

/**
 * Files attached in a plugin's chat box (MessageInput of the SDK, 4rtofl/Gasho.Epic#1002, plugins/conversation.tsx), sent
 * as the session screen's are. Off: that box takes none.
 */
export const CHAT_ATTACHMENTS = "chat-attachments";

/**
 * The usage limits of Antigravity's accounts (4rtofl/Gasho.Epic#1053): each group of models' 5-hour and weekly ones, in
 * the accounts and in the footer of a session of Antigravity, where gasho-daemon reads them (canReadAntigravityUsage).
 * Off: neither shows them.
 */
export const ANTIGRAVITY_USAGE = "antigravity-usage";

/**
 * The models Claude Code offers each account (MachineInfo.modelCatalog, AgentAccount.modelCatalog; 4rtofl/Gasho.Epic#1159)
 * in the model pickers and the default model's cards: those it does not list among the others first, with the newest of
 * a family none of them is of (Mythos), and the rest under 「その他のモデル」 (lib/model-catalog.ts). Off, and while no
 * list came: the five of /model's picker, and none but those is sent.
 */
export const MODEL_CATALOG = "model-catalog";

/**
 * 「CVP」 after the model's name of a session that the Cyber Verification Program is on for, when the model is Opus,
 * Sonnet or Mythos (4rtofl/Gasho.Epic#1069, lib/cvp.ts): on the home screen's cards, the reply cards and the chat box's
 * model picker; and the switch 「CVP が有効」
 * in the 「…」 of an account of Claude Code (unified-accounts). Off: neither is shown.
 */
export const CVP_MODEL_LABEL = "cvp-model-label";

/**
 * The views of plugins' daemon parts of plugin API 2 (WebAssembly components, 4rtofl/Gasho.Epic#1175), drawn from the
 * trees gasho-hub carries (plugins/views.tsx), where gasho-daemon runs the component. Off: the plugins' web parts
 * (web.js) draw those places, as before.
 */
export const WASM_PLUGINS = "wasm-plugins";

/** Whether the sidebar shows 「Beta 機能」: on the Beta channel of a Gasho server that tells of them. */
export const showsBeta = (beta: BetaInfo | undefined): boolean => beta?.channel === "beta";

/** Whether the feature `id` is enabled for this page (not when the Gasho server did not say). */
export const betaEnabled = (beta: BetaInfo | undefined, id: string): boolean => beta?.features.some((f) => f.id === id && f.enabled) ?? false;

const PART_NAMES: Record<BetaPart, string> = { web: "gasho-web", daemon: "gasho-daemon" };

/** The parts a feature needs, as a card says them: 「gasho-web 1.43.0 以上」. */
export function requiresText(f: BetaFeature): string[] {
  return (Object.keys(PART_NAMES) as BetaPart[]).flatMap((p) => (f.requires[p] ? [`${PART_NAMES[p]} ${f.requires[p]} 以上`] : []));
}

/** What a card says of a part that is not there. */
export function missingText(m: BetaMissing): string {
  const part = PART_NAMES[m.part];
  // A gasho-daemon's: on which working server.
  const where = m.part === "daemon" && (m.name || m.machine) ? `${m.name || m.machine} の ` : "";
  const have = m.have ? `今は ${m.have}` : "版が分かりません";
  switch (m.reason) {
    case "version":
      return `${where}${part} の更新が要ります（${m.need} 以上。${have}）。`;
    case "undeclared":
      return `${where}${part}（${m.have ?? "版が分からないもの"}）は、この機能に対応していません。`;
    case "offline":
      return `${part}（${m.need} 以上）がつながっていません。`;
  }
}

/** The features whose name or id holds what is searched for, case ignored; all of them while nothing is. */
export function findFeatures(features: readonly BetaFeature[], query: string): BetaFeature[] {
  const q = query.trim().toLowerCase();
  return q ? features.filter((f) => f.name.toLowerCase().includes(q) || f.id.includes(q)) : [...features];
}

/** The URL of an Issue named as "owner/repo#123"; undefined when it is not one. */
export function issueUrl(issue: string): string | undefined {
  const m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#([1-9][0-9]*)$/.exec(issue);
  return m ? `https://github.com/${m[1]}/${m[2]}/issues/${m[3]}` : undefined;
}
