// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「Ctrl+Enter で送信する」 of the settings' 「一般」 (4rtofl/Gasho.Epic#1035): on, Enter adds a line in the chat box and
// Ctrl+Enter (⌘+Enter) sends. Kept in this browser's localStorage, so a phone and a computer each keep their own. Off,
// the chat box is as it was.
import { useFlag } from "./flag.ts";

const KEY = "gasho.ctrlEnterSend";

/** Whether 「Ctrl+Enter で送信する」 is on in this browser, and a way to turn it on or off. */
export function useCtrlEnterSendSetting(): [boolean, (on: boolean) => void] {
  return useFlag(KEY, false);
}

/** PromptInput's enterToSend: false while it is on, else the box's own default. */
export function useEnterToSend(): false | undefined {
  const [on] = useCtrlEnterSendSetting();
  return on ? false : undefined;
}
