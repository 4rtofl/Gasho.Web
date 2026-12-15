// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// copyToClipboard (lib/utils.ts) on a page opened over http, where it copies through a textarea of its own.
import { afterEach, expect, test, vi } from "vitest";
import { copyToClipboard } from "@/lib/utils";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "execCommand");
  document.body.replaceChildren();
});

test("over http, the focus goes back to where it was once the text is copied (a copy button keeps it)", async () => {
  vi.stubGlobal("isSecureContext", false);
  let copied: string | undefined;
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: () => {
      copied = (document.activeElement as HTMLTextAreaElement | null)?.value;
      return true;
    },
  });
  const button = document.createElement("button");
  document.body.append(button);
  button.focus();
  expect(await copyToClipboard("コピーする文")).toBe(true);
  expect(copied).toBe("コピーする文");
  expect(document.activeElement).toBe(button);
});
