// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The home's notifications tile (NotificationStack).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { NotificationStack } from "@/components/ui/notification-stack";

test("a notification's body is reached with Tab and opened with Enter or Space, as it is by pressing it", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  render(<NotificationStack notifications={[{ id: "n1", title: "alpha の応答が終わりました", description: "答え" }]} onSelect={onSelect} onDismiss={() => {}} />);
  const body = screen.getByRole("button", { name: /alpha の応答が終わりました/ });
  await user.tab();
  expect(document.activeElement).toBe(body);
  await user.keyboard("{Enter}");
  expect(onSelect).toHaveBeenLastCalledWith("n1");
  await user.keyboard(" ");
  expect(onSelect).toHaveBeenCalledTimes(2);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "既読にする" }));
});

test("「すべて既読」は、onDismissAll を渡したときに 1 件以上あれば出て、押すと onDismissAll を呼ぶ。0 件では出ない", async () => {
  const user = userEvent.setup();
  const onDismissAll = vi.fn();
  const one = [{ id: "n1", title: "alpha の応答が終わりました", description: "" }];
  const { rerender } = render(<NotificationStack notifications={one} onDismissAll={onDismissAll} />);
  await user.click(screen.getByRole("button", { name: "すべて既読" }));
  expect(onDismissAll).toHaveBeenCalledOnce();

  rerender(<NotificationStack notifications={[]} onDismissAll={onDismissAll} />);
  expect(screen.queryByRole("button", { name: "すべて既読" })).toBeNull();
  // Without onDismissAll, there is no button, however many there are.
  rerender(<NotificationStack notifications={one} />);
  expect(screen.queryByRole("button", { name: "すべて既読" })).toBeNull();
});
