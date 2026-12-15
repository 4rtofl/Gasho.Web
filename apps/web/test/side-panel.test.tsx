// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The frame of a session's panel (components/side-panel).
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { SidePanel } from "@/components/side-panel";

test("the Esc that closes the panel beside the session is taken by it: the screen does not let the selected rows go too", () => {
  const onClose = vi.fn();
  // App lets the sidebar's selected rows go on an Esc that nothing else took (defaultPrevented).
  const taken: boolean[] = [];
  const onKey = (e: KeyboardEvent) => taken.push(e.defaultPrevented);
  window.addEventListener("keydown", onKey);
  try {
    render(
      <SidePanel title="ファイル" docked onClose={onClose}>
        <button type="button">a.ts</button>
      </SidePanel>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "a.ts" }), { key: "Escape", keyCode: 27 });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(taken).toEqual([true]);
  } finally {
    window.removeEventListener("keydown", onKey);
  }
});
