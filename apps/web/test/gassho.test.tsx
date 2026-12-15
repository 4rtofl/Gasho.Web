// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The screen the logo opens (components/gassho.tsx).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { GasshoOverlay } from "@/components/gassho";

test("Tab and Shift+Tab keep the focus on the screen, a modal one, where Esc closes it", async () => {
  const user = userEvent.setup();
  render(
    <>
      <button type="button">後ろの画面のボタン</button>
      <GasshoOverlay from={{ x: 10, y: 10, size: 18 }} logo="🙏" href="https://example.com" onClose={vi.fn()} />
    </>,
  );
  const dialog = screen.getByRole("dialog", { name: "合掌" });
  expect(document.activeElement).toBe(dialog);
  for (let i = 0; i < 3; i++) {
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
  }
  for (let i = 0; i < 3; i++) {
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  }
});
