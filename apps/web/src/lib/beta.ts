// The Beta features (4rtofl/Gasho.Epic#262) as the screen sees them: the ones this screen knows, which it says to the
// Gasho server when it connects (features: beta), and the words the 「Beta 機能」 screen shows for what the Gasho server
// tells of them (docs/beta-features.md of 4rtofl/Gasho.Hub). Whether a feature is enabled is the Gasho server's to
// decide: useBetaFeature (store.ts) only reads it.
import type { BetaFeature, BetaInfo, BetaMissing, BetaPart } from "@gasho/protocol";

/**
 * The ids of the Beta features this screen knows: what it says to the Gasho server. A feature whose code is in the
 * screen is listed here, and its code asks useBetaFeature whether it is enabled.
 */
export const BETA_FEATURES: readonly string[] = ["session-paging", "plugin-page-popout", "skill-tags", "attachment-thumbnails", "github-automations", "settings-sidebar", "plugins-card-grid", "clone-palette", "ai-response-cards", "notification-read-all", "devices-cards", "session-accounts", "codex-account-servers", "account-usage", "activity-while-working", "reply-images", "reply-visuals", "just-chat-pickers", "beta-screen-columns", "work-steps", "api-accounts", "review-request-automations"];

/** The session screen that shows a conversation a turn at a time (4rtofl/Gasho.Epic#312). */
export const SESSION_PAGING = "session-paging";

/** A plugin's page in a window of its own, from the bar over it (4rtofl/Gasho.Epic#316, lib/popout.ts). */
export const PLUGIN_PAGE_POPOUT = "plugin-page-popout";

/** The skills used in a turn, as tags of their names on its page (4rtofl/Gasho.Epic#322): with SESSION_PAGING only. */
export const SKILL_TAGS = "skill-tags";

/** The images attached to a message, shown small in it in place of their chips (4rtofl/Gasho.Epic#328). */
export const ATTACHMENT_THUMBNAILS = "attachment-thumbnails";

/** The automations that start sessions on GitHub's events, and their screen 「自動処理」 (4rtofl/Gasho.Epic#251). */
export const GITHUB_AUTOMATIONS = "github-automations";

/** The settings screen as the categories in the sidebar and the content of the one picked (4rtofl/Gasho.Epic#320). */
export const SETTINGS_SIDEBAR = "settings-sidebar";

/** The plugins screen as a grid of cards to narrow down, each opening its plugin's detail (4rtofl/Gasho.Epic#331). */
export const PLUGINS_CARD_GRID = "plugins-card-grid";

/** The clone dialog that picks the repository, its place and its name in one box (4rtofl/Gasho.Epic#335). */
export const CLONE_PALETTE = "clone-palette";

/** Claude's replies on the session screen in cards, a turn to a card, with copy and regenerate (4rtofl/Gasho.Epic#361). */
export const AI_RESPONSE_CARDS = "ai-response-cards";

/** The home notifications tile's button that reads every notification it lists at once (4rtofl/Gasho.Epic#342). */
export const NOTIFICATION_READ_ALL = "notification-read-all";

/** The 端末 screen with the state of everything in a sentence at its top, and a card for each device (4rtofl/Gasho.Epic#337). */
export const DEVICES_CARDS = "devices-cards";

/** A session of Claude Code started, forked or opened again with an account picked for it (4rtofl/Gasho.Epic#498). */
export const SESSION_ACCOUNTS = "session-accounts";

/**
 * …and of Codex, whose app-server runs for each account, so that switching its default stops no turn
 * (4rtofl/Gasho.Epic#499).
 */
export const CODEX_ACCOUNT_SERVERS = "codex-account-servers";

/**
 * The usage limits of each account of Claude Code and Codex, read when the accounts or the launch form open, and those of
 * a session's own account in its footer (4rtofl/Gasho.Epic#500).
 */
export const ACCOUNT_USAGE = "account-usage";

/**
 * With AI_RESPONSE_CARDS: while the agent works on a turn (or has said it waits to go on, SessionInfo.awaiting), only its
 * AI Agent Activity shows, in the conversation; once the turn is done, only its card of the answer (4rtofl/Gasho.Epic#548).
 */
export const ACTIVITY_WHILE_WORKING = "activity-while-working";

/**
 * The images of Claude's Markdown in the conversation (`![説明](…)`) shown as pictures, not as links to them: those on
 * the web, and those on the working server read from the session (4rtofl/Gasho.Epic#576, components/reply-image.tsx).
 */
export const REPLY_IMAGES = "reply-images";

/**
 * The gasho-ui blocks of an agent's replies (```gasho-ui, JSON) drawn as figures with EasyUI's charts and cards, not as
 * code (4rtofl/Gasho.Epic#647, components/reply-visuals).
 */
export const REPLY_VISUALS = "reply-visuals";

/**
 * The SDK's MessageInput with the buttons of the model and the effort level (a slider) that a plugin asks for with
 * `pickers` (4rtofl/Gasho.Epic#649, plugin API 1.30).
 */
export const JUST_CHAT_PICKERS = "just-chat-pickers";

/**
 * The 「Beta 機能」 screen as a list of the features, a row each with its switch, beside the detail of the one picked
 * (4rtofl/Gasho.Epic#659, views/beta-columns.tsx).
 */
export const BETA_SCREEN_COLUMNS = "beta-screen-columns";

/**
 * With ACTIVITY_WHILE_WORKING: while the agent works on a turn in which it wrote its steps with Gasho's tool set_steps,
 * the activity is those steps on easyui's Stepper (4rtofl/Gasho.Epic#702, lib/work-steps.ts). Once the turn is over
 * while the agent waits to go on with steps not done, its card shows with the steps beside it (4rtofl/Gasho.Epic#734,
 * components/waiting-steps.tsx).
 */
export const WORK_STEPS = "work-steps";

/**
 * With SESSION_ACCOUNTS: the API connections added on a working server as accounts of Claude Code
 * (AgentAccount.api), picked like the others, and shown apart on the accounts screen (4rtofl/Gasho.Epic#715).
 */
export const API_ACCOUNTS = "api-accounts";

/**
 * With GITHUB_AUTOMATIONS: the automations that start on a review requested of someone, and those whose sessions start
 * with Claude in Chrome (4rtofl/Gasho.Epic#730). gasho-daemon runs them while it is enabled; the 「自動処理」 screen lists
 * them either way, and says on those of a review requested that they start nothing while it is not.
 */
export const REVIEW_REQUEST_AUTOMATIONS = "review-request-automations";

/** Whether the sidebar shows 「Beta 機能」: on the Beta channel of a Gasho server that tells of them. */
export const showsBeta = (beta: BetaInfo | undefined): boolean => beta?.channel === "beta";

/** Whether the feature `id` is enabled for this page (not when the Gasho server did not say). */
export const betaEnabled = (beta: BetaInfo | undefined, id: string): boolean => beta?.features.some((f) => f.id === id && f.enabled) ?? false;

const PART_NAMES: Record<BetaPart, string> = { web: "gasho-web", daemon: "gasho-daemon" };

export const STATUS_NAMES: Record<BetaFeature["status"], string> = { trial: "試用中", iterate: "改善中" };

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
