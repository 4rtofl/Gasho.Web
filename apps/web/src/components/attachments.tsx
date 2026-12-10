// The files the user attached to a message in a session's conversation (sent from Gasho: gasho-daemon saved them and
// mentioned them as @path), as chips by their names; with the Beta feature attachment-thumbnails, an image as a small
// picture of it (4rtofl/Gasho.Epic#328). A chip or a picture opens the file in a dialog when a plugin's attachment
// viewer (P23) shows its extension, or when it is an image, which Gasho shows zoomed (components/image-preview); the
// viewer reads the file through the Gasho server (GET /media/…), as the files Claude sent are read.
import { Paperclip, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useContext, useEffect, useState } from "react";
import type { MachineInfo, SessionInfo } from "@gasho/protocol";
import { AttachedImage } from "@/components/image-preview";
import { SentFilesSource } from "@/components/sent-files";
import { ATTACHMENT_THUMBNAILS } from "@/lib/beta";
import { useFocusBack } from "@/lib/focus-back";
import { isAttachedImage } from "@/lib/image-preview/images";
import { mediaUrl } from "@/lib/sent-files";
import { useAppSelector, useBetaFeature } from "@/lib/store";
import { cn } from "@/lib/utils";
import { PluginAttachmentView, useAttachmentViewer } from "@/plugins/parts";

const CHIP = "mr-1.5 mb-1 inline-flex max-w-full items-center gap-1.5 rounded-lg bg-white/[0.06] px-2 py-1 text-xs";
/**
 * A small picture: a box of one size before the image has come and after, so that the conversation does not move when
 * it comes, and so that the pictures of a message line up side by side as its chips do. The image fills it, cut to it,
 * as the input's own pictures of attached images (components/ui/prompt-input).
 */
const THUMBNAIL =
  "mr-1.5 mb-1 inline-flex h-24 w-32 cursor-zoom-in overflow-hidden rounded-lg border border-border/60 bg-white/[0.06] align-top outline-none hover:border-border focus-visible:ring-2 focus-visible:ring-ring/50";

/** A file by its name (its path on hover, `title`). */
export function FileChip({ name, title }: { name: string; title?: string }) {
  return (
    <span title={title} className={CHIP}>
      <Paperclip className="size-3.5 shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/**
 * A file attached to a message, at `path` on the working server. It can be pressed only while a plugin's viewer shows
 * its extension or it is an image, and the file can be read (the session's working server is connected); then it opens
 * in that viewer, or in Gasho's view of an image. With the Beta feature attachment-thumbnails, an image is a small
 * picture of it, and its chip again when the image cannot be read (the file is gone).
 */
export function AttachmentChip({ name, path }: { name: string; path: string }) {
  const source = useContext(SentFilesSource);
  const found = useAttachmentViewer(name);
  const machine = useAppSelector((s) => s.machines.find((m) => m.id === source?.machine));
  const session = machine?.sessions.find((s) => s.sessionId === source?.sessionId);
  const thumbnails = useBetaFeature(ATTACHMENT_THUMBNAILS);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  // Read again once the Gasho server is connected again: it may have failed only because the server was away.
  const connected = useAppSelector((s) => s.connected);
  useEffect(() => setFailed(false), [path, connected]);
  if ((!found && !isAttachedImage(name)) || !source?.online || !machine || !session) return <FileChip name={name} title={path} />;
  const url = mediaUrl(machine.id, session.sessionId, path);
  return (
    <>
      {thumbnails && isAttachedImage(name) && !failed ? (
        <button type="button" title={`${path}（押すと表示）`} onClick={() => setOpen(true)} className={THUMBNAIL}>
          <img src={url} alt={name} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} className="size-full object-cover" />
        </button>
      ) : (
        <button
          type="button"
          title={`${path}（押すと表示）`}
          onClick={() => setOpen(true)}
          className={cn(CHIP, "outline-none hover:bg-white/[0.1] focus-visible:ring-2 focus-visible:ring-ring/50")}
        >
          <Paperclip className="size-3.5 shrink-0" />
          <span className="truncate">{name}</span>
        </button>
      )}
      {open && <AttachmentDialog viewer={found} machine={machine} session={session} name={name} path={path} url={url} onClose={() => setOpen(false)} />}
    </>
  );
}

const CLOSE =
  "grid size-9 shrink-0 place-items-center rounded-full text-white/85 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60";

/**
 * The plugin's viewer of an attached file (`viewer`; without one, Gasho's view of an image), over the whole screen as
 * the viewer of Claude's files, below its name.
 */
function AttachmentDialog({
  viewer,
  machine,
  session,
  name,
  path,
  url,
  onClose,
}: {
  viewer: ReturnType<typeof useAttachmentViewer>;
  machine: MachineInfo;
  session: SessionInfo;
  name: string;
  path: string;
  url: string;
  onClose: () => void;
}) {
  // It has no Dialog.Trigger, which Radix would give the focus back to: the chip it was opened from gets it.
  const back = useFocusBack();
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/90 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          onOpenAutoFocus={back.opened}
          onCloseAutoFocus={back.closed}
          className="fixed inset-0 z-[91] flex flex-col outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
          style={{ padding: "var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)" }}
        >
          <div className="flex shrink-0 items-center gap-1 px-2 py-1.5 text-white sm:px-3">
            <Dialog.Title className="min-w-0 flex-1 truncate px-1 text-sm font-medium" title={path}>
              {name}
            </Dialog.Title>
            <Dialog.Close aria-label="閉じる" title="閉じる（Esc）" className={CLOSE}>
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">添付したファイル</Dialog.Description>
          <div className="min-h-0 flex-1 overflow-auto px-2 pb-2 sm:px-4 sm:pb-4">
            {viewer ? <PluginAttachmentView {...viewer} machine={machine} session={session} url={url} name={name} /> : <AttachedImage url={url} name={name} />}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
