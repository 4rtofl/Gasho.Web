// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { codeChars } from "@/components/ui/otp-input";
import { PairView } from "@/views/pair";

const api = vi.hoisted(() => ({ pairBrowser: vi.fn(async () => {}) }));
vi.mock("@/lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api")>()), pairBrowser: api.pairBrowser }));
vi.mock("@/lib/store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/store")>()), start: vi.fn(async () => {}) }));

beforeEach(() => {
  api.pairBrowser.mockClear();
});

const boxes = () => Array.from({ length: 8 }, (_, i) => screen.getByLabelText(`8 文字中 ${i + 1} 文字め`) as HTMLInputElement);
const shown = () =>
  boxes()
    .map((b) => b.value || "_")
    .join("");

test("codeChars は、使える 31 種の文字だけを大文字で残す", () => {
  expect(codeChars(" abcd-ef23 ")).toBe("ABCDEF23");
  expect(codeChars("ILO01ilo!@# xyz")).toBe("XYZ");
});

test("登録コードは「登録コード」のまとまりの中の、4・「-」・4 の 8 つのマスで出る", () => {
  render(<PairView />);
  const group = screen.getByRole("group", { name: "登録コード" });
  expect(group.querySelectorAll("input")).toHaveLength(8);
  expect(group.textContent).toBe("-");
  expect(boxes()[0].autocomplete).toBe("one-time-code");
});

test.each(["abcd-ef23", "ABCDEF23", "  abcd-ef23\n"])("「%s」を貼ると、8 マスに ABCDEF23 が入り、名前の欄にフォーカスが移る", async (text) => {
  render(<PairView />);
  const user = userEvent.setup();
  await user.click(boxes()[3]);
  await user.paste(text);
  expect(shown()).toBe("ABCDEF23");
  expect(document.activeElement).toBe(screen.getByLabelText("この端末の名前"));
});

test("1 文字ずつ打つと次のマスへ進み、小文字は大文字になり、I・L・O・0・1 や記号は入らない", async () => {
  render(<PairView />);
  const user = userEvent.setup();
  await user.click(boxes()[0]);
  await user.keyboard("aIb-L!O0c1");
  expect(shown()).toBe("ABC_____");
  expect(document.activeElement).toBe(boxes()[3]);
});

test("Backspace は今のマスを消し、空のマスでは前のマスへ戻って消す。← → でマスを移る", async () => {
  render(<PairView />);
  const user = userEvent.setup();
  await user.click(boxes()[0]);
  await user.keyboard("ABC");
  await user.keyboard("{Backspace}");
  expect(shown()).toBe("AB______");
  expect(document.activeElement).toBe(boxes()[2]);
  await user.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(document.activeElement).toBe(boxes()[0]);
  await user.keyboard("{ArrowRight}{Backspace}");
  expect(shown()).toBe("A_______");
});

test("パスワードの管理の自動入力で 1 つめのマスにコードが入ると、8 マスに分ける", async () => {
  render(<PairView />);
  const user = userEvent.setup();
  // An autofill sets the whole code in the box with one input event.
  await user.click(boxes()[0]);
  fireEvent.change(boxes()[0], { target: { value: "ABCD-EF23" } });
  expect(shown()).toBe("ABCDEF23");
});

test("8 文字そろうまで「登録する」を押せず、押すと ABCD-EF23 の形で送る", async () => {
  render(<PairView />);
  const user = userEvent.setup();
  const submit = screen.getByRole("button", { name: "登録する" });
  await user.click(boxes()[0]);
  await user.keyboard("ABCDEF2");
  expect(submit).toHaveProperty("disabled", true);
  await user.keyboard("3");
  expect(submit).toHaveProperty("disabled", false);
  // Filling the code does not send it.
  expect(api.pairBrowser).not.toHaveBeenCalled();
  await user.click(submit);
  expect(api.pairBrowser).toHaveBeenCalledWith("ABCD-EF23", expect.any(String));
});
