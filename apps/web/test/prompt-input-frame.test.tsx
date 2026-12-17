// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The chat box's frame (Tailwind's ring) and its shadow, which are both a box-shadow: a box-shadow in the box's style
// would take the place of the frame's.
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { PromptInput } from "@/components/ui/prompt-input";

const frame = () => screen.getByRole("textbox", { name: "メッセージ" }).closest<HTMLElement>(".ring-1")!;

test("the chat box draws its frame with its shadow", () => {
  render(<PromptInput onSend={() => {}} />);
  expect(frame().style.boxShadow).toBe("");
  // Tailwind draws the shadow of shadow-[…] with the ring's.
  expect(frame().classList).toContain("shadow-[0_1px_2px_rgba(0,0,0,0.04),0_18px_40px_-24px_rgba(0,0,0,0.25)]");
});
