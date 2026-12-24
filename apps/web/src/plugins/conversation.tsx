// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The `transcript` and `message-input` of a plugin's tree: a session's conversation, drawn as the session screen draws
// it (components/transcript.tsx), and a chat box that sends messages to it. A plugin can show a session on a page of its
// own with them, such as a chat that belongs to no folder (Just Chat, 4rtofl/Gasho.Epic#176), which the lists of
// sessions leave out.
import { useEffect, useMemo, useState } from "react";
import type { EffortLevel, InputFile, PluginInfo, SessionModel, SwitchField } from "@gasho/protocol";
import { HibernationNotice } from "@/components/hibernation-notice";
import { Transcript as TranscriptView } from "@/components/transcript";
import { PromptInput } from "@/components/ui/prompt-input";
import { canDo } from "@/lib/agents";
import { useEnterToSend } from "@/lib/ctrl-enter-send";
import { promptDraft } from "@/lib/drafts";
import { encodeFiles, filesProblem } from "@/lib/input-files";
import { addPending, noneWaiting, pendingShown, removePending, sessionWorking, settlePending, usePending } from "@/lib/pending";
import { inputFeatures } from "@/lib/session-models";
import { getAppState, loadTranscript, sendCommand, showTranscript, transcriptKey, useAppSelector } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useMessagePickers } from "./message-pickers";
import { usePluginInfo } from "./scope";

/**
 * What became of something asked for. `unknown`: the connection to the Gasho server closed before the result came, so it
 * may have been done: doing it again may do it twice.
 */
type CallResult<T> = { ok: true; data: T } | { ok: false; error: string; unknown?: true };

/**
 * What is sent to a session: the text, and what to switch the session to before it, for this session only, as the chat
 * box's pickers do. Switching works in sessions started from Gasho, with a gasho-daemon that lists the field in
 * `MachineInfo.features` (0.6.0 and later); elsewhere the text is sent as it is and the field is `unapplied`.
 */
interface SendInput {
  machine: string;
  sessionId: string;
  text: string;
  /** Claude Code's model and effort level: for a session of Claude Code. */
  model?: SessionModel;
  effort?: EffortLevel;
  ultracode?: boolean;
  /**
   * For a session of an agent that lists its own models (Codex, Antigravity; AgentInfo.models), one of them
   * (AgentModel.id) and one of its effort levels (AgentModel.efforts), in place of `model` and `effort`.
   */
  agentModel?: string;
  agentEffort?: string;
}

/** What sending did besides: what it could not switch, and why, for people. */
interface SendInputResult {
  /** The input waits for the session to become idle (Gasho types it in then). */
  queued: boolean;
  warning?: string;
  /** Fields asked to switch that were not: the session keeps what it had. */
  unapplied?: SwitchField[];
}

const noInput = (info: PluginInfo) => `${info.manifest.name} には、セッションに発言を送る権限がありません（gasho-plugin.json の permissions）。`;

/**
 * Sends a message from a plugin to a session (MessageInput, or what a view asks for): it shows at the end of the conversation at
 * once (lib/pending), and the operations log says which plugin sent it (`via`). `files` are those attached in
 * MessageInput's box; what a view asks for has none.
 */
export async function sendFromPlugin(info: PluginInfo, input: SendInput, files: readonly File[] = []): Promise<CallResult<SendInputResult>> {
  const { machine, sessionId, text, model, effort, ultracode, agentModel, agentEffort } = input;
  if (!info.manifest.permissions?.includes("session.input")) return { ok: false, error: noInput(info) };
  const tooLarge = filesProblem(files);
  if (tooLarge) return { ok: false, error: tooLarge };
  const key = transcriptKey(machine, sessionId);
  const pending = addPending(key, { text: text.trim(), files: files.map((f) => f.name), after: getAppState().transcripts[key]?.total ?? 0 });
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
    removePending(key, pending);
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
export function Transcript({ machine, sessionId, className }: { machine: string; sessionId: string; className?: string }) {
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
        source={source}
      />
    </div>
  );
}

/**
 * A chat box for a session (MessageInput; needs the permission "session.input"): a text, sent as sendFromPlugin sends it,
 * and files where the session takes them (4rtofl/Gasho.Epic#957). While the session works, its
 * send button stops it when the box is empty (and Esc does). What is typed is kept per session, as in the session
 * screen's chat box. With `pickers`, the buttons of the model and the effort level
 * (plugins/message-pickers.tsx).
 */
export function MessageInput({
  machine,
  sessionId,
  placeholder,
  pickers = false,
  onSent,
  className,
  autoFocus = false,
}: {
  machine: string;
  sessionId: string;
  placeholder?: string;
  pickers?: boolean;
  onSent?: (result: CallResult<SendInputResult>) => void;
  className?: string;
  autoFocus?: boolean;
}) {
  const info = usePluginInfo();
  const enterToSend = useEnterToSend();
  const { m, s } = useAppSelector((st) => {
    const m = st.machines.find((x) => x.id === machine);
    return { m, s: m?.sessions.find((x) => x.sessionId === sessionId) };
  });
  const key = transcriptKey(machine, sessionId);
  const [said, setSaid] = useState<{ text: string; error: boolean }>();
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

  const picked = useMessagePickers(pickers, key, m, s, problem !== undefined || offline);

  const stop = async () => {
    const r = await sendCommand(machine, { type: "session.interrupt", sessionId }, 70_000);
    if (!r.ok) setSaid({ text: r.error ?? "止められませんでした。", error: true });
    else if (r.warning) setSaid({ text: r.warning, error: false });
  };

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      {m && s && <HibernationNotice machine={m} session={s} />}
      <PromptInput
        autoFocus={autoFocus}
        enterToSend={enterToSend}
        onSend={async ({ text, files }) => {
          setSaid(undefined);
          // With the buttons, what they picked and the session does not use yet.
          const switchTo = picked?.switch ?? {};
          const r = await sendFromPlugin(info, { machine, sessionId, text, ...switchTo }, files);
          if (!r.ok && !r.unknown) {
            setSaid({ text: r.error, error: true });
            // Back in the box, to be sent again.
            throw new Error(r.error);
          }
          if (!r.ok) setSaid({ text: `送れたかが分かりません：${r.error}`, error: true });
          else if (r.data.warning) setSaid({ text: r.data.warning, error: false });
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
      />
      {(said || status || picked?.note) && (
        <p className={cn("mt-1.5 px-3 text-xs", said?.error ? "text-red-400" : said ? "text-amber-400" : "text-muted-foreground")}>
          {said?.text ?? status ?? picked?.note}
        </p>
      )}
    </div>
  );
}
