// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The SDK's Transcript and MessageInput (plugin API 1.23): a session's conversation, drawn as the session screen draws
// it (components/transcript.tsx), and a chat box that sends messages to it. A plugin can show a session on a page of its
// own with them, such as a chat that belongs to no folder (Just Chat, 4rtofl/Gasho.Epic#176), which the lists of
// sessions leave out.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CallResult, MessageInputProps, SendInput, SendInputResult, TranscriptProps } from "@gasho/plugin-sdk";
import type { InputFile, PluginInfo } from "@gasho/protocol";
import { HibernationNotice } from "@/components/hibernation-notice";
import { Transcript as TranscriptView } from "@/components/transcript";
import { PromptInput, type PromptInputHandle } from "@/components/ui/prompt-input";
import { UnsentMessages } from "@/components/unsent-messages";
import { canDo } from "@/lib/agents";
import { useEnterToSend } from "@/lib/ctrl-enter-send";
import { promptDraft, type Unsent, useUnsent } from "@/lib/drafts";
import { encodeFiles, filesProblem } from "@/lib/input-files";
import { addPending, noneWaiting, pendingShown, removePending, sessionWorking, settlePending, usePending } from "@/lib/pending";
import { inputFeatures } from "@/lib/session-models";
import { getAppState, loadTranscript, sendCommand, showTranscript, transcriptKey, useAppSelector } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useMessagePickers } from "./message-pickers";
import { usePluginInfo } from "./sdk";

const noInput = (info: PluginInfo) => `${info.manifest.name} には、セッションに発言を送る権限がありません（gasho-plugin.json の permissions）。`;

/**
 * Sends a message from a plugin to a session (useSendInput, MessageInput): it shows at the end of the conversation at
 * once (lib/pending), and the operations log says which plugin sent it (`via`). `files` are those attached in
 * MessageInput's box; a plugin's own call (SendInput) has none. `onLost`: given the message when the connection closed
 * before its result came, for the box to keep; a plugin's own call is only told so (`unknown`).
 */
export async function sendFromPlugin(
  info: PluginInfo,
  input: SendInput,
  files: readonly File[] = [],
  onLost?: (message: Unsent) => void,
): Promise<CallResult<SendInputResult>> {
  const { machine, sessionId, text, model, effort, ultracode, agentModel, agentEffort } = input;
  if (!info.manifest.permissions?.includes("session.input")) return { ok: false, error: noInput(info) };
  const tooLarge = filesProblem(files);
  if (tooLarge) return { ok: false, error: tooLarge };
  const key = transcriptKey(machine, sessionId);
  const message = { text: text.trim(), files: files.map((f) => f.name), after: getAppState().transcripts[key]?.total ?? 0 };
  const sentAt = Date.now();
  const pending = addPending(key, message);
  let encoded: InputFile[];
  try {
    encoded = await encodeFiles(files);
  } catch {
    removePending(key, pending);
    return { ok: false, error: "添付したファイルを読み込めませんでした。" };
  }
  const r = await sendCommand(
    machine,
    {
      type: "session.input",
      sessionId,
      text,
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
      ...(ultracode !== undefined ? { ultracode } : {}),
      ...(agentModel ? { agentModel } : {}),
      ...(agentEffort ? { agentEffort } : {}),
      ...(encoded.length > 0 ? { files: encoded } : {}),
      via: info.id,
    },
    // A little longer than the Gasho server waits for the working server.
    160_000,
  );
  if (!r.ok) {
    // After /clear, it is looked for in the new conversation, from its first entry (see movePending).
    const after = removePending(key, pending)?.after ?? message.after;
    if (r.unknown) onLost?.({ id: pending, text: message.text, files: [...files], sent: { ...message, after, at: sentAt } });
    return { ok: false, error: r.error ?? "送れませんでした。", ...(r.unknown ? { unknown: true } : {}) };
  }
  settlePending(key, pending, r.queued ? "queued" : "sent");
  return {
    ok: true,
    data: { queued: r.queued === true, ...(r.warning ? { warning: r.warning } : {}), ...(r.unapplied?.length ? { unapplied: r.unapplied } : {}) },
  };
}

/** Why a session's conversation or chat box cannot be shown, for people; undefined when it can. */
function sessionProblem(machine: string, sessionId: string, known: { machine: boolean; session: boolean; managed: boolean }): string | undefined {
  if (!known.machine) return `working server ${machine} のことが分かりません。`;
  if (!known.session) return `このセッション（${sessionId}）は見つかりません。終了したか、working server の gasho-daemon が接続していません。`;
  if (!known.managed) return "このセッションは Gasho から起動したものではないので、表示しません。";
  return undefined;
}

/**
 * A session's conversation (Transcript). It reads the latest page when drawn (and when its working server connects),
 * older ones as the reader scrolls up, and what the session adds as it comes, as the session screen does.
 */
export function Transcript({ machine, sessionId, footer, className }: TranscriptProps) {
  usePluginInfo(); // only in a plugin's part
  const { m, s, t } = useAppSelector((st) => {
    const m = st.machines.find((x) => x.id === machine);
    return { m, s: m?.sessions.find((x) => x.sessionId === sessionId), t: st.transcripts[transcriptKey(machine, sessionId)] };
  });
  const now = useNow();
  const sent = usePending(transcriptKey(machine, sessionId));
  const shown = s?.managed === true;
  useEffect(() => (shown ? showTranscript(machine, sessionId) : undefined), [machine, sessionId, shown]);
  useEffect(() => {
    if (m?.connected && shown) loadTranscript(machine, sessionId);
  }, [machine, sessionId, m?.connected, shown]);
  const online = m?.connected === true;
  const source = useMemo(() => ({ machine, sessionId, online }), [machine, sessionId, online]);

  const problem = sessionProblem(machine, sessionId, { machine: m !== undefined, session: s !== undefined, managed: shown });
  if (problem) return <p className={cn("p-4 text-center text-sm text-muted-foreground", className)}>{problem}</p>;
  const pending = sent.filter((p) => pendingShown(p, t?.entries ?? [], t?.start ?? 0, s?.pendingInputs ?? 0, now));
  return (
    <div className={cn("h-full min-h-0", className)}>
      <TranscriptView
        key={`${machine}/${sessionId}`}
        state={t}
        pending={pending}
        onLoadOlder={() => loadTranscript(machine, sessionId, true)}
        footer={footer}
        source={source}
      />
    </div>
  );
}

/**
 * A chat box for a session (MessageInput; needs the permission "session.input"): a text, sent as useSendInput sends it,
 * and files where the session takes them (4rtofl/Gasho.Epic#957). While the session works, its
 * send button stops it when the box is empty (and Esc does). What is typed is kept per session, as in the session
 * screen's chat box. With `pickers` (plugin API 1.30), the buttons of the model and the effort level
 * (plugins/message-pickers.tsx).
 */
export function MessageInput({
  machine,
  sessionId,
  placeholder,
  pickers,
  model,
  effort,
  agentModel,
  agentEffort,
  onPicksChange,
  onSent,
  className,
}: MessageInputProps) {
  const info = usePluginInfo();
  const enterToSend = useEnterToSend();
  const { m, s } = useAppSelector((st) => {
    const m = st.machines.find((x) => x.id === machine);
    return { m, s: m?.sessions.find((x) => x.sessionId === sessionId) };
  });
  const key = transcriptKey(machine, sessionId);
  const [said, setSaid] = useState<{ text: string; error: boolean }>();
  const input = useRef<PromptInputHandle>(null);
  const [, setUnsent] = useUnsent(key);
  const permitted = info.manifest.permissions?.includes("session.input") === true;
  // Messages that waited on the working server have been typed into the session once it has none waiting, and a message
  // typed while the session works waits in its agent until it is done (lib/pending).
  useEffect(() => {
    if (s && !s.pendingInputs) noneWaiting(key);
  }, [key, s, s?.pendingInputs]);
  useEffect(() => sessionWorking(key, s?.status === "busy"), [key, s?.status]);

  const problem = !permitted
    ? noInput(info)
    : sessionProblem(machine, sessionId, { machine: m !== undefined, session: s !== undefined, managed: s?.managed === true });
  const offline = m?.connected !== true;
  const busy = s?.status === "busy";
  const takesFiles = m !== undefined && s !== undefined && inputFeatures(m).includes("files") && canDo(m, s, "files");
  const status = problem ?? (offline ? "working server がオフラインです。" : s?.pendingInputs ? `送信待ち ${s.pendingInputs} 件。作業が終わったら順に送ります。` : undefined);

  const pickersOn = pickers === true;
  const picked = useMessagePickers(
    pickersOn,
    key,
    m,
    s,
    { model, effort, agentModel, agentEffort },
    onPicksChange,
    problem !== undefined || offline,
  );

  const stop = async () => {
    const r = await sendCommand(machine, { type: "session.interrupt", sessionId }, 70_000);
    if (!r.ok) setSaid({ text: r.error ?? "止められませんでした。", error: true });
    else if (r.warning) setSaid({ text: r.warning, error: false });
  };

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      {m && s && <HibernationNotice machine={m} session={s} />}
      <PromptInput
        enterToSend={enterToSend}
        onSend={async ({ text, files }) => {
          setSaid(undefined);
          // With the buttons, what they picked and the session does not use yet; without, what the plugin gave.
          const switchTo = picked
            ? picked.switch
            : { ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(agentModel ? { agentModel } : {}), ...(agentEffort ? { agentEffort } : {}) };
          // Not put back in the box at once when its result never came: it may have been typed into the session, and could
          // be sent twice (UnsentMessages).
          const r = await sendFromPlugin(info, { machine, sessionId, text, ...switchTo }, files, (lost) => setUnsent((list) => [...list, lost]));
          if (!r.ok && !r.unknown) {
            setSaid({ text: r.error, error: true });
            // Back in the box, to be sent again.
            throw new Error(r.error);
          }
          if (r.ok && r.data.warning) setSaid({ text: r.data.warning, error: false });
          if (r.ok && r.data.unapplied?.length) picked?.unapplied(r.data.unapplied, switchTo);
          onSent?.(r);
        }}
        streaming={busy}
        onStop={() => void stop()}
        disabled={problem !== undefined || offline}
        models={picked?.models ?? []}
        {...(picked ? { model: picked.model, onModelChange: picked.onModelChange, modelPending: picked.modelPending, actions: picked.actions } : {})}
        draft={promptDraft(key)}
        allowAttachments={takesFiles}
        maxLength={20_000}
        placeholder={placeholder ?? "メッセージを入力…"}
        hint={false}
        ref={input}
      />
      {(said || status || picked?.note) && (
        <p className={cn("mt-1.5 px-3 text-xs", said?.error ? "text-red-400" : said ? "text-amber-400" : "text-muted-foreground")}>
          {said?.text ?? status ?? picked?.note}
        </p>
      )}
      <UnsentMessages session={key} input={input} takesFiles={takesFiles && problem === undefined && !offline} />
    </div>
  );
}
