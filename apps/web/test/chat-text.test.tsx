// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The conversation's text size picked (useChatTextSize), as kept in localStorage. The pure parts are in chat-text.test.ts.
import { act, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { useChatTextSize } from "@/lib/chat-text";

function Size() {
  const [size] = useChatTextSize();
  return <p>{size}px</p>;
}

test("a size picked in another tab while nothing showed it shows once the conversation opens again", () => {
  localStorage.removeItem("gasho.chatTextSize");
  const first = render(<Size />);
  expect(screen.getByText("14px")).toBeTruthy();
  first.unmount();
  // Picked in another tab meanwhile.
  localStorage.setItem("gasho.chatTextSize", "18");
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "gasho.chatTextSize", newValue: "18" }));
  });
  render(<Size />);
  expect(screen.getByText("18px")).toBeTruthy();
});
