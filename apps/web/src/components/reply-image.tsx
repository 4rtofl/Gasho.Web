// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// An image of Claude's Markdown in the conversation (`![説明](…)`), shown as a picture (4rtofl/Gasho.Epic#576): one on
// the web as GitHubMarkdown's WebImage loads it (webImageSrc, no referrer), one on the working server read from the
// session (lib/reply-images.ts). When it cannot be read or is not an image, it is a link to it (`fallback`).
import { useContext, useEffect, useState, type ReactNode } from "react";
import { SentFilesSource } from "@/components/sent-files";
import { webImageSrc } from "@/lib/github-html";
import { isSvgName, localImage } from "@/lib/reply-images";
import { mediaUrl } from "@/lib/sent-files";
import { fileKey, loadFile, useAppSelector } from "@/lib/store";

export interface ReplyImageProps {
  src?: string;
  alt?: string;
  /** What shows when the picture does not: the link to it. */
  fallback: ReactNode;
}

const IMG = "inline-block h-auto max-h-[70vh] max-w-full rounded-md align-middle";

export function ReplyImage({ src, alt, fallback }: ReplyImageProps) {
  if (!src) return <>{fallback}</>;
  const web = webImageSrc(src);
  if (web) return <Picture url={web} alt={alt} fallback={fallback} />;
  return <SessionImage src={src} alt={alt} fallback={fallback} />;
}

/** A picture from `url`; `fallback` once it fails to load. */
function Picture({ url, alt, fallback }: { url: string; alt?: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState<string>();
  // Read again once the Gasho server is connected again: it may have failed only because the network was away.
  const connected = useAppSelector((s) => s.connected);
  useEffect(() => setFailed(undefined), [connected]);
  if (failed === url) return <>{fallback}</>;
  return <img src={url} alt={alt ?? ""} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(url)} className={IMG} />;
}

/**
 * A picture on the working server, of the session whose conversation is shown (SentFilesSource): read with file.get
 * when it is in the session's folder, as the files panel reads it; by its absolute path through GET /media/… else, which
 * gives it when the session sent it or was given it.
 */
function SessionImage({ src, alt, fallback }: { src: string; alt?: string; fallback: ReactNode }) {
  const source = useContext(SentFilesSource);
  const machine = source?.machine ?? "";
  const sessionId = source?.sessionId ?? "";
  const cwd = useAppSelector((s) => s.machines.find((m) => m.id === machine)?.sessions.find((x) => x.sessionId === sessionId)?.cwd);
  const at = source && localImage(src, cwd);
  if (!source?.online || !at) return <>{fallback}</>;
  if (at.rel !== undefined) return <FolderImage machine={machine} sessionId={sessionId} rel={at.rel} alt={alt} fallback={fallback} />;
  return <Picture url={mediaUrl(machine, sessionId, at.abs)} alt={alt} fallback={fallback} />;
}

/**
 * A picture in the session's folder, read as the files panel reads it (file.get): again each time it comes on the page
 * and once the page is connected again, as the agent may have made the file, or made it anew, since it was last read.
 * What it showed before stays until the answer has come: the picture, or the link when there was none.
 */
function FolderImage({ machine, sessionId, rel, alt, fallback }: { machine: string; sessionId: string; rel: string; alt?: string; fallback: ReactNode }) {
  const key = fileKey(machine, sessionId, rel);
  const connected = useAppSelector((s) => s.connected);
  const f = useAppSelector((s) => s.files[key], (a, b) => a === b);
  useEffect(() => {
    if (connected) loadFile(machine, sessionId, rel);
  }, [connected, machine, sessionId, rel]);
  const file = f?.file;
  const url = file?.image
    ? `data:${file.image.mime};base64,${file.image.data}`
    : file?.text !== undefined && isSvgName(rel)
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.text)}`
      : undefined;
  // The last answer had no picture: its link does not turn into the box below, and back, each time it is read again.
  const [missing, setMissing] = useState(false);
  if (f && !f.loading && missing !== !url) setMissing(!url);
  if (url) return <Picture url={url} alt={alt} fallback={fallback} />;
  if (!missing && (!f || f.loading)) {
    // As large as a small picture while it is read, so that the text after it moves less when it comes.
    return <span role="img" aria-label={alt || "画像"} aria-busy="true" className="inline-block h-24 w-40 animate-pulse rounded-md bg-foreground/5 align-middle" />;
  }
  return <>{fallback}</>;
}
