// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's web part for the tests of the plugins' parts, written as a plugin's build turns one into: React and the
// SDK come from what Gasho's screen shares (globalThis.__gasho, sdk.tsx). The screen loads it as it loads any (registry.ts).
import type { AnswerSelectionProps, AttachmentViewerProps, FileViewerProps, GashoSdk, MessagePicks } from "@gasho/plugin-sdk";
import type { SessionModel } from "@gasho/protocol";
import type * as ReactType from "react";

const { modules } = (globalThis as unknown as { __gasho: { modules: { react: typeof ReactType; "@gasho/plugin-sdk": GashoSdk } } }).__gasho;
const React = modules.react;
const sdk = modules["@gasho/plugin-sdk"];
const h = React.createElement;

function Notes() {
  const [shown] = sdk.useSetting<boolean>("shown");
  const [count, setCount] = sdk.useSharedState("count", 0);
  const send = sdk.useSendInput();
  const call = sdk.useCall();
  const removeSession = sdk.useRemoveSession();
  const launch = sdk.useLaunchSession();
  const [said, setSaid] = React.useState("");
  const ctx = sdk.useSessionContext();
  return h(
    sdk.Panel,
    { title: "メモ" },
    h("p", null, shown ? "表示する" : "表示しない"),
    h("button", { type: "button", onClick: () => void setCount((n) => n + 1).catch((e: Error) => setSaid(e.message)) }, `数 ${count}`),
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await send({ machine: ctx!.machine.id, sessionId: ctx!.session.sessionId, text: "続けて" });
          setSaid(r.ok ? "送りました" : r.unknown ? `分からない：${r.error}` : r.error);
        },
      },
      "続けてと送る",
    ),
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await call({ machine: ctx!.machine.id, method: "save" });
          setSaid(r.ok ? "書きました" : r.unknown ? `分からない：${r.error}` : r.error);
        },
      },
      "書く",
    ),
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await send({ machine: ctx!.machine.id, sessionId: ctx!.session.sessionId, text: "見直して", effort: "max" });
          setSaid(r.ok ? `送りました${r.data.queued ? "（待ち）" : ""}${r.data.unapplied ? `（${r.data.unapplied.join("・")} はそのまま：${r.data.warning}）` : ""}` : r.error);
        },
      },
      "Max で見直してと送る",
    ),
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await removeSession({ machine: ctx!.machine.id, sessionId: ctx!.session.sessionId });
          setSaid(r.ok ? "削除しました" : r.error);
        },
      },
      "このセッションを削除",
    ),
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await launch({ machine: ctx!.machine.id, cwd: ctx!.session.cwd });
          setSaid(r.ok ? "起動しました" : r.error);
        },
      },
      "ここで起動",
    ),
    said && h("p", null, said),
  );
}

/** Its view of pictures in the file panel (P20): what it got, and a button to the next file of the folder. */
function Shot({ path, file, entries, openFile }: FileViewerProps) {
  if (path.endsWith("boom.png")) throw new Error("壊れました");
  const ctx = sdk.useSessionContext();
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  const names = entries?.filter((e) => e.kind === "file").map((e) => e.name);
  const next = names?.[names.indexOf(path.slice(folder.length)) + 1];
  return h(
    "div",
    null,
    h("p", null, `${path}（${file.size} バイト、${ctx?.session.sessionId}）`),
    h("p", null, names ? `同じフォルダー：${names.join("・")}` : "同じフォルダーを読み込み中"),
    next && h("button", { type: "button", onClick: () => openFile(folder + next) }, "次のファイル"),
  );
}

/** Its part by text selected in Claude's answers (P22): what it got, and a button that keeps what it shows. */
/** A file attached in a session's conversation (P23): what it is given, and the session the SDK's hooks find. */
function Attached({ url, name, session }: AttachmentViewerProps) {
  const ctx = sdk.useSessionContext();
  return h("p", null, `添付 ${name}（${session.sessionId}、${ctx?.session.sessionId}）${url}`);
}

function Word({ text, answer, start, end, session }: AnswerSelectionProps) {
  const [asked, setAsked] = React.useState(false);
  const ctx = sdk.useSessionContext();
  return h(
    "div",
    null,
    h("p", null, `「${text}」${start}〜${end}（${answer.slice(start, end) === text ? "本文のとおり" : "本文と違う"}、${session.sessionId}、${ctx?.session.sessionId}）`),
    h("p", null, `本文：${answer.replaceAll("\n", "⏎")}`),
    asked ? h("p", null, `「${text}」の意味`) : h("button", { type: "button", onClick: () => setAsked(true) }, "意味"),
  );
}

/** The terminal of the session's folder (plugin API 1.22), with "終了". */
function Shell() {
  const ctx = sdk.useSessionContext();
  const end = sdk.useTerminalEnd();
  const [said, setSaid] = React.useState("");
  return h(
    sdk.Panel,
    {
      title: "シェル",
      actions: h(
        "button",
        {
          type: "button",
          onClick: async () => {
            const r = await end({ machine: ctx!.machine.id, sessionId: ctx!.session.sessionId });
            setSaid(r.ok ? "終了しました" : r.error);
          },
        },
        "終了",
      ),
    },
    h(sdk.Terminal, { machine: ctx!.machine.id, sessionId: ctx!.session.sessionId, onExit: (e) => setSaid(`終わった ${e.code ?? e.error ?? ""}`) }),
    said && h("p", null, said),
  );
}

/**
 * A chat (plugin API 1.23): starts one on the working server of `machine` with the chat's settings, and shows the
 * conversation of `session` with a chat box under it. Plugin API 1.24: opens the chat of `session` again once its session
 * ended, and wakes it when it is hibernated.
 */
function Chat({ params }: { params: Record<string, string> }) {
  const launch = sdk.useLaunchSession();
  const resume = sdk.useResumeSession();
  const wake = sdk.useWakeSession();
  const [said, setSaid] = React.useState("");
  const machine = params.machine ?? "m1";
  return h(
    "div",
    { style: { height: 600 } },
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await launch({ machine, cwd: "/data/chats/c1", agent: "codex", model: "sonnet", effort: "low", profile: "chat" });
          setSaid(r.ok ? `起動しました ${r.sessionId}` : r.error);
        },
      },
      "チャットを起動",
    ),
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await resume({ machine, sessionId: params.session ?? "c1" });
          setSaid(r.ok ? `再開しました ${r.sessionId}${r.warning ? ` ${r.warning}` : ""}` : r.error);
        },
      },
      "チャットを再開",
    ),
    h(
      "button",
      {
        type: "button",
        onClick: async () => {
          const r = await wake({ machine, sessionId: params.session ?? "c1" });
          setSaid(r.ok ? "起こしました" : r.error);
        },
      },
      "チャットを起こす",
    ),
    said && h("p", null, said),
    params.session &&
      h(sdk.Transcript, {
        machine,
        sessionId: params.session,
        // Plugin API 1.30: the buttons of the model and the effort level, with `pickers=1`.
        footer: h(sdk.MessageInput, {
          machine,
          sessionId: params.session,
          placeholder: "チャットに入力",
          onSent: (r) => setSaid(r.ok ? "送りました" : r.error),
          ...(params.pickers ? { pickers: true, onPicksChange: (p: MessagePicks) => setSaid(`選びました ${JSON.stringify(p)}`) } : {}),
          ...(params.model ? { model: params.model as SessionModel } : {}),
        }),
      }),
  );
}

/** The next instructions, as the OK plugin shows them; says where it was drawn, as the SDK's session context says. */
function Next() {
  const ctx = sdk.useSessionContext();
  return h("p", { "data-next": "" }, ctx?.replyCardEnd ? "次の候補（カード）" : "次の候補（末尾）");
}

export default sdk.definePlugin({
  pages: {
    list: ({ params }) => h(sdk.Page, { title: "メモの一覧" }, `ページ ${params.tag ?? ""}`),
    chat: Chat,
    boom: () => {
      throw new Error("壊れました");
    },
  },
  sessionHeader: [
    { id: "notes", label: "メモ", panel: { id: "notes" } },
    // Only for a session with a name: `when` decides.
    { id: "named", label: "名前あり", when: ({ session }) => Boolean(session.name), onClick: () => Promise.reject(new Error("押せませんでした")) },
  ],
  sessionPanels: {
    notes: Notes,
    shell: Shell,
    boom: () => {
      throw new Error("壊れました");
    },
  },
  // With and without the dot, in either case: they are the same.
  fileViewers: [{ id: "shots", extensions: [".PNG", "gif"], component: Shot }],
  attachmentViewers: [{ id: "attached", extensions: ["png"], component: Attached }],
  // Only for a word: `when` decides.
  answerSelection: [{ id: "word", when: ({ selection }) => selection.text.length <= 20, component: Word }],
  // As the OK plugin puts its next instructions (4rtofl/Gasho.Epic#471): at the bottom of the latest reply's card
  // (P24) when the screen has the place, otherwise at the end of the conversation (P13).
  replyCardEnd: [{ id: "next", component: Next }],
  conversationEnd: [
    { id: "next", when: (ctx) => !ctx.replyCardEnd, component: Next },
    {
      id: "end",
      component: ({ session }) => {
        if (session.name === "boom") throw new Error("壊れました");
        return h("p", null, "会話の終わり");
      },
    },
  ],
});
