// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// EasyUI's Smooth Accordion as Gasho has it (components/ui/smooth-accordion.tsx): one fold whose state is given, opened
// and folded by its heading, with the mouse or the keyboard, with no motion under prefers-reduced-motion.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SmoothAccordionItem } from "@/components/ui/smooth-accordion";

beforeEach(() => {
  const media = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    if (!query.includes("prefers-reduced-motion")) return media(query);
    return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function Fold({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <SmoothAccordionItem
      title="確かめたこと"
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        onOpenChange?.(o);
      }}
    >
      <p>本文の全部</p>
    </SmoothAccordionItem>
  );
}

test("folded at first, it opens and folds again on its heading, and says so", async () => {
  const user = userEvent.setup();
  const changes: boolean[] = [];
  render(<Fold onOpenChange={(o) => changes.push(o)} />);
  const heading = screen.getByRole("button", { name: "確かめたこと" });
  expect(heading.getAttribute("aria-expanded")).toBe("false");
  expect(heading.hasAttribute("aria-controls")).toBe(false);
  expect(screen.queryByText("本文の全部")).toBeNull();

  await user.click(heading);
  expect(heading.getAttribute("aria-expanded")).toBe("true");
  const body = screen.getByText("本文の全部");
  expect(heading.getAttribute("aria-controls")).toBe(body.closest("[id]")!.id);

  await user.click(heading);
  expect(heading.getAttribute("aria-expanded")).toBe("false");
  await waitFor(() => expect(screen.queryByText("本文の全部")).toBeNull());
  expect(changes).toEqual([true, false]);
});

test("Enter and Space open and fold it", async () => {
  const user = userEvent.setup();
  render(<Fold />);
  const heading = screen.getByRole("button", { name: "確かめたこと" });
  heading.focus();
  await user.keyboard("{Enter}");
  expect(heading.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("本文の全部")).toBeTruthy();
  await user.keyboard(" ");
  expect(heading.getAttribute("aria-expanded")).toBe("false");
  await waitFor(() => expect(screen.queryByText("本文の全部")).toBeNull());
});

test("with prefers-reduced-motion, it opens at its full height at once", async () => {
  const user = userEvent.setup();
  render(<Fold />);
  await user.click(screen.getByRole("button", { name: "確かめたこと" }));
  const content = screen.getByText("本文の全部").closest<HTMLElement>("[id]")!;
  // No motion: already at its end, not on its way from a height of 0.
  expect(content.style.opacity).toBe("1");
  expect(content.style.height).toBe("auto");
});
