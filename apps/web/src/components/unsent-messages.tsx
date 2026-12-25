// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { useEffect, type RefObject } from "react";
import type { PromptInputHandle } from "@/components/ui/prompt-input";
import { promptDraft, useUnsent } from "@/lib/drafts";
import { notRecordedYet } from "@/lib/pending";
import { useAppSelector } from "@/lib/store";

/**
 * The connection closed before a message's result came. A message that comes while Claude works waits on the working
 * server until it is done; this page may not know yet that the session works (it sends nothing while it knows).
 */
const UNKNOWN_SENT_HEAD =
  "Gasho サーバーとの接続が切れたので、送れたか分かりません。Claude の作業中に届いた指示は、作業が終わってから会話に出ます。";
const UNKNOWN_SENT = `${UNKNOWN_SENT_HEAD}出なければ、入力欄に戻して、もう一度送ってください。`;
/** When the page read again less of the conversation than came after the message was sent: it may show in the rest. */
const UNKNOWN_SENT_UNREAD = `${UNKNOWN_SENT_HEAD}切れているあいだに進んだ会話は、上に遡ると読み込みます。そこにも出ていなければ、入力欄に戻して、もう一度送ってください。`;

/**
 * Under a session's chat box (the session screen's, and the plugins' MessageInput): the messages sent from it when the
 * connection closed before their results came (lib/drafts' useUnsent), put back in the box only when asked. Nothing
 * while there are none. `session`: its transcriptKey; `input`: the box; `takesFiles`: whether the box takes files now.
 */
export function UnsentMessages({
  session,
  input,
  takesFiles,
}: {
  session: string;
  input: RefObject<PromptInputHandle | null>;
  takesFiles: boolean;
}) {
  const transcript = useAppSelector((st) => st.transcripts[session]);
  const [unsent, setUnsent] = useUnsent(session);
  // One the conversation shows as it was sent was typed into the session after all.
  useEffect(() => {
    if (!transcript) return;
    setUnsent((list) => notRecordedYet(list, transcript.entries, transcript.start));
  }, [transcript, setUnsent]);
  const first = unsent[0];
  if (!first) return null;

  // Puts back the oldest one: each goes back as it was sent, to be sent again on its own.
  const putBack = () => {
    const draft = promptDraft(session);
    if (first.text) {
      // What was typed since stays, before it.
      const typed = draft.get().text.trimEnd();
      input.current?.setValue(typed ? `${typed}\n${first.text}` : first.text);
    }
    input.current?.attach(first.files);
    // The box takes no files while the working server is offline, nor more than it holds: those stay to put back.
    const taken = draft.get().attachments;
    const left = first.files.filter(
      (f) => !taken.some((a) => a.name === f.name && a.size === f.size && a.file.lastModified === f.lastModified),
    );
    setUnsent((list) =>
      left.length > 0
        ? list.map((u) => (u.id === first.id ? { ...u, text: "", files: left } : u))
        : list.filter((u) => u.id !== first.id),
    );
    input.current?.focus();
  };

  return (
    <p className="mt-1.5 px-3 text-xs text-amber-400">
      {transcript && first.sent.after < transcript.start ? UNKNOWN_SENT_UNREAD : UNKNOWN_SENT}
      <button
        type="button"
        onClick={putBack}
        // Only files are left, and the box takes none now.
        disabled={!first.text && !takesFiles}
        className="ml-1.5 font-medium underline decoration-amber-400/50 underline-offset-4 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
      >
        {unsent.length > 1 ? `入力欄に戻す（残り ${unsent.length} 件）` : "入力欄に戻す"}
      </button>
      {/* For one that reached the session but shows in the conversation otherwise (a slash command's note). The
          oldest only, as 入力欄に戻す takes it: the next ones may not have reached it. */}
      <button
        type="button"
        onClick={() => setUnsent((list) => list.slice(1))}
        className="ml-3 font-medium underline decoration-amber-400/50 underline-offset-4 hover:text-foreground"
      >
        閉じる
      </button>
    </p>
  );
}
