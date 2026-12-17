// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// 「Ctrl+Enter で送信する」 of the settings' 「一般」 (the Beta feature ctrl-enter-send, 4rtofl/Gasho.Epic#1035): on, Enter
// adds a line in the chat box and Ctrl+Enter (⌘+Enter) sends. Kept in this browser's localStorage, so a phone and a
// computer each keep their own. Off, and while the Beta feature is not enabled, the chat box is as it was.
import { CTRL_ENTER_SEND } from "./beta.ts";
import { useFlag } from "./flag.ts";
import { useBetaFeature } from "./store.ts";

const KEY = "gasho.ctrlEnterSend";

/** Whether 「Ctrl+Enter で送信する」 is on in this browser, and a way to turn it on or off. */
export function useCtrlEnterSendSetting(): [boolean, (on: boolean) => void] {
  return useFlag(KEY, false);
}

/** PromptInput's enterToSend: false while it is on and the Beta feature is enabled, else the box's own default. */
export function useEnterToSend(): false | undefined {
  const enabled = useBetaFeature(CTRL_ENTER_SEND);
  const [on] = useCtrlEnterSendSetting();
  return enabled && on ? false : undefined;
}
