import { expect, test } from "vitest";
import { offsetBelow } from "@/components/repo-filter";

// An iPhone 15's window (659 high), the button of the menu 24 high.
const H = 659;
const at = (top: number) => ({ top, bottom: top + 24 });

test("メニューの一番小さい形がボタンの下に収まるときは、ボタンの 4px 下に開く", () => {
  expect(offsetBelow(at(100), 375, H)).toBe(4);
  // Just room: 659 - 8 - 272 = 379 = 375 + 4. 1px lower, the gap narrows first, then the menu moves up.
  expect(offsetBelow(at(248), 375, H)).toBe(4);
  expect(offsetBelow(at(249), 375, H)).toBe(3);
  expect(offsetBelow(at(254), 375, H)).toBe(-2);
});

test("収まらないときは、下端が画面の端から 8px になるまで、ボタンに重ねて上へずらす（4rtofl/Gasho.Web#135）", () => {
  // Below the button at 310 (bottom 334): 659 - 8 - 334 = 317 of room, 58 short.
  const offset = offsetBelow(at(310), 375, H);
  expect(offset).toBe(-58);
  expect(334 + offset + 375).toBe(H - 8);
});

test("画面がメニューより低いときは、上端を画面の端から 8px に留め、そこから下はメニューがスクロールする", () => {
  const offset = offsetBelow(at(310), 700, H);
  expect(334 + offset).toBe(8);
});
