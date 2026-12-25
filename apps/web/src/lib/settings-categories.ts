// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The categories of the settings on the settings screen (4rtofl/Gasho.Epic#320), the words
// each is found by, and what is typed in 「設定を探す」, which the sidebar and a phone's list share while the settings
// are open.
import { useSyncExternalStore } from "react";

export type SettingsCategoryId = "general" | "display" | "notify" | "claude" | "codex" | "antigravity" | "qwen" | "sidebar" | "plugins" | "about" | "retirement";

/** The names of the settings in each category, which it is found by besides its own name and what its row says. */
export const CATEGORY_WORDS: Record<SettingsCategoryId, string> = {
  general: "Ctrl+Enter で送信する Enter 改行 送信",
  display: "会話の文字の大きさ 見本",
  notify: "この端末に通知する Web Push ホームに出す通知 ベル 完了 確認待ち 入力待ち エラー",
  claude: "既定のエージェント モデル Effort Opus Fable Sonnet Haiku",
  codex: "既定のエージェント モデル Effort",
  antigravity: "既定のエージェント モデル Effort",
  qwen: "既定のエージェント モデル Effort 思考なし",
  sidebar: "worktree の見出し 手で決めた状態",
  plugins: "プラグインの設定",
  about: "バージョン gasho-hub gasho-daemon gasho-web プラグインの API コピー 更新",
  retirement: "撤退 アプリ Gasho Canary 移り方 止め方",
};

const fold = (text: string) => text.normalize("NFKC").toLowerCase();

/** Whether every word of `query` is in one of `texts` (any case, full-width or half-width alike). An empty query finds all. */
export function matchesQuery(query: string, texts: readonly string[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hay = fold(texts.join(" "));
  return words.every((w) => hay.includes(w));
}

let query = "";
const listeners = new Set<() => void>();

export function setSettingsQuery(q: string): void {
  if (q === query) return;
  query = q;
  for (const l of listeners) l();
}

export function useSettingsQuery(): [string, (q: string) => void] {
  const q = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => query,
  );
  return [q, setSettingsQuery];
}
