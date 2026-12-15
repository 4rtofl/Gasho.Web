// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A fenced code block of Markdown, as both of the conversation's ways of drawing Claude's text draw it (MarkdownText in
// components/markdown.tsx, MarkdownBlocks in components/ui/ai-response.tsx): a gasho-ui block of an agent's reply is
// a figure (VisualEnv); any other block is code.
import { CodeBlock } from "@/components/ui/ai-response";
import { VISUAL_LANG } from "@/lib/reply-visuals/spec.ts";
import { useVisualEnv } from "./env";
import { ReplyVisual } from "./reply-visual";

/** `open`: the block's closing fence is not there (yet); undefined when the parser does not say. */
export function FenceView({ language, code, open }: { language: string; code: string; open?: boolean }) {
  const env = useVisualEnv();
  if (language === VISUAL_LANG && env.enabled) {
    // A block still being written (not closed, or not known to be) shows as one being made until it can be read.
    return <ReplyVisual code={code} pending={env.streaming && open !== false} animate={env.animate} dataTable={env.dataTable === true} />;
  }
  return <CodeBlock language={language} code={code} className="my-3" />;
}
