// An image of Claude's Markdown in the conversation (`![説明](…)`), shown as a picture with the Beta feature reply-images
// (4rtofl/Gasho.Epic#576): one on the web as GitHubMarkdown's WebImage loads it (webImageSrc, no referrer), one on the
// working server read from the session (lib/reply-images.ts). Without the feature, or when it cannot be read or is not
// an image, it is what the conversation showed before: a link to it (`fallback`).
import { useContext, useEffect, useState, type ReactNode } from "react";
import { SentFilesSource } from "@/components/sent-files";
import { REPLY_IMAGES } from "@/lib/beta";
import { webImageSrc } from "@/lib/github-html";
import { isSvgName, localImage } from "@/lib/reply-images";
import { mediaUrl } from "@/lib/sent-files";
import { fileKey, loadFile, useAppSelector, useBetaFeature } from "@/lib/store";

export interface ReplyImageProps {
  src?: string;
  alt?: string;
  /** What shows when the picture does not: the link to it. */
  fallback: ReactNode;
}

const IMG = "inline-block h-auto max-h-[70vh] max-w-full rounded-md align-middle";

export function ReplyImage({ src, alt, fallback }: ReplyImageProps) {
  const on = useBetaFeature(REPLY_IMAGES);
  if (!on || !src) return <>{fallback}</>;
  const web = webImageSrc(src);
  if (web) return <Picture url={web} alt={alt} fallback={fallback} />;
  return <SessionImage src={src} alt={alt} fallback={fallback} />;
}

/** A picture from `url`; `fallback` once it fails to load. */
function Picture({ url, alt, fallback }: { url: string; alt?: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState<string>();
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

/** A picture in the session's folder, read as the files panel reads it (file.get). */
function FolderImage({ machine, sessionId, rel, alt, fallback }: { machine: string; sessionId: string; rel: string; alt?: string; fallback: ReactNode }) {
  const key = fileKey(machine, sessionId, rel);
  const connected = useAppSelector((s) => s.connected);
  const f = useAppSelector((s) => s.files[key], (a, b) => a === b);
  const asked = f !== undefined;
  useEffect(() => {
    if (connected && !asked) loadFile(machine, sessionId, rel);
  }, [connected, asked, machine, sessionId, rel]);
  const file = f?.file;
  const url = file?.image
    ? `data:${file.image.mime};base64,${file.image.data}`
    : file?.text !== undefined && isSvgName(rel)
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.text)}`
      : undefined;
  if (url) return <Picture url={url} alt={alt} fallback={fallback} />;
  if (!f || f.loading) {
    // As large as a small picture while it is read, so that the text after it moves less when it comes.
    return <span role="img" aria-label={alt || "画像"} aria-busy="true" className="inline-block h-24 w-40 animate-pulse rounded-md bg-foreground/5 align-middle" />;
  }
  return <>{fallback}</>;
}
