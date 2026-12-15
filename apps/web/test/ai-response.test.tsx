// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// easyui.site's AI Response as Gasho shows Claude's replies in it (4rtofl/Gasho.Epic#361): its parser draws what
// react-markdown with GitHub's extensions drew, links stay safe, images are links, raw HTML is text; the header names
// the model and the state; the buttons are in Japanese, without ratings.
import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { AIResponse, AIResponseActions, AIResponseHeader, AIResponseToolsSummary, MarkdownBlocks } from "@/components/ui/ai-response";

test("tables with their alignment, task lists, nested lists, code blocks, quotes and line breaks are drawn as before", () => {
  const { container } = render(
    <MarkdownBlocks
      text={[
        "# 見出し",
        "1 行目",
        "2 行目",
        "",
        "| 名前 | 数 |",
        "| :--- | ---: |",
        "| `a\\|b` | 3 |",
        "",
        "- [x] 済んだこと",
        "- [ ] まだのこと",
        "",
        "3. 三つめ",
        "4. 四つめ",
        "   - 入れ子",
        "",
        "```ts",
        "const a = 1;",
        "```",
        "",
        "> 引用の **太字**",
        "",
        "~~取り消し~~ と _強調_ と snake_case_name と \\*そのまま\\*",
      ].join("\n")}
    />,
  );
  expect(screen.getByRole("heading", { level: 1, name: "見出し" })).toBeTruthy();
  // A single newline is a line break.
  expect(container.querySelector("p br")).toBeTruthy();

  const table = screen.getByRole("table");
  expect(within(table).getByRole("columnheader", { name: "数" }).style.textAlign).toBe("right");
  expect(within(table).getByText("a|b").tagName).toBe("CODE");

  const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
  expect(boxes.map((b) => b.checked)).toEqual([true, false]);
  expect(boxes.every((b) => b.disabled)).toBe(true);
  expect(screen.getByText("済んだこと")).toBeTruthy();

  const ol = container.querySelector("ol");
  expect(ol?.getAttribute("start")).toBe("3");
  expect(ol?.querySelector("li ul li")?.textContent).toBe("入れ子");

  expect(screen.getByText("const a = 1;").closest("pre")).toBeTruthy();
  expect(screen.getByRole("button", { name: "コードをコピー" })).toBeTruthy();
  expect(container.querySelector("blockquote strong")?.textContent).toBe("太字");
  expect(container.querySelector("del")?.textContent).toBe("取り消し");
  expect(container.querySelector("em")?.textContent).toBe("強調");
  expect(container.textContent).toContain("snake_case_name");
  expect(container.textContent).toContain("*そのまま*");
});

test("unsafe links are not links, images are links to them, and raw HTML is shown as text", () => {
  const { container } = render(
    <MarkdownBlocks
      text={[
        "[危ない](javascript:alert(1)) と [安全](https://example.com/a) と https://example.com/bare と <https://example.com/angle>",
        "",
        "![図](https://example.com/x.png)",
        "",
        '<img src="https://example.com/y.png" onerror="alert(1)"> <script>alert(1)</script>',
      ].join("\n")}
    />,
  );
  expect(screen.getByText("危ない").closest("a")).toBeNull();
  expect(screen.getByRole("link", { name: "安全" }).getAttribute("href")).toBe("https://example.com/a");
  expect(screen.getByRole("link", { name: "https://example.com/bare" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "https://example.com/angle" })).toBeTruthy();
  // Nothing is loaded from other servers.
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("script")).toBeNull();
  expect(screen.getByRole("link", { name: "画像：図" }).getAttribute("href")).toBe("https://example.com/x.png");
  expect(container.textContent).toContain("<script>alert(1)</script>");
});

test("the header names the model and the state, with no default model; the actions copy and regenerate, without ratings", () => {
  const { rerender } = render(
    <AIResponse status="generating" modelName="Opus 5.5" onRegenerate={() => {}}>
      <AIResponseHeader title="Claude" />
      <AIResponseActions />
    </AIResponse>,
  );
  expect(screen.getByText("Opus 5.5")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("生成中");
  expect(screen.getByRole("button", { name: "返答をコピー" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "返答を作り直す" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: /良い|Good|Poor/ })).toBeNull();

  for (const [status, label] of [
    ["complete", "完了"],
    ["cancelled", "中断"],
    ["error", "エラー"],
  ] as const) {
    rerender(
      <AIResponse status={status}>
        <AIResponseHeader title="Claude" />
      </AIResponse>,
    );
    expect(screen.getByRole("status").textContent).toBe(label);
  }
  expect(screen.queryByText("EasyAI 2.0")).toBeNull();
});

test("the tools summary counts the calls, their errors and one running, and draws what it opens only while open", async () => {
  render(
    <AIResponseToolsSummary toolCount={3} errors={1} running>
      <p>呼び出しの一覧</p>
    </AIResponseToolsSummary>,
  );
  const button = screen.getByRole("button", { name: /ツールを 3 回使いました/ });
  expect(button.textContent).toContain("エラー 1 回");
  expect(button.textContent).toContain("実行中");
  expect(screen.queryByText("呼び出しの一覧")).toBeNull();
  button.click();
  expect(await screen.findByText("呼び出しの一覧")).toBeTruthy();
});
