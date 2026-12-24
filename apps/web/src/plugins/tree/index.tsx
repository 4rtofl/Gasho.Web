// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The tree of a plugin's view (plugin API 2: interface `parts`, revision 1, 4rtofl/Gasho.Web#385, and `parts-2`,
// revision 2, 4rtofl/Gasho.Web#442), drawn with Gasho's own parts. The screen runs no code of the plugin: what the
// person presses, sends, moves or drops goes to the plugin's handle as a ui-event (`onEvent`); typing, tabs and what is
// open stay in the screen.
//
// A tree of revision 1 is put in the shape of revision 2 first (upgrade.ts), so that one code draws both. Its flat list
// is then made into nodes that hold each other, the same objects as in the tree before where nothing changed (nodes.ts),
// which the parts draw (node.tsx: layout, shown, pressed, choosing, typing, lists, gasho). What the person made of the
// view is kept beside them (state.ts). A part of a newer revision shows as one this screen cannot draw, and the rest of
// the tree is drawn.
import { ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PluginAnyTree, PluginUiEvent, PluginViewHeader } from "@gasho/protocol";
import { backTo, parseHash } from "@/lib/route";
import { cn } from "@/lib/utils";
import type { TreeHost } from "./drafts";
import { ToneIcon } from "./icons";
import { EVEN } from "./looks";
import { Nodes, NodeView, UNKNOWN_PART } from "./node";
import { linkTree, type LinkedTree, type TreeNode } from "./nodes";
import { forBrowser } from "./press";
import { ViewDialog } from "./pressed";
import { PART_TAGS, REVISION, TOLD_REVISION, treeProblem } from "./schema";
import { Scope, type ViewScope } from "./scope";
import { usePlaceScrolled } from "./scrolled";
import { ViewState } from "./state";
import { destinationOf } from "./target";
import { upgradeTree } from "./upgrade";

export { PART_TAGS, REVISION, TOLD_REVISION, UNKNOWN_PART };
export type { TreeHost };

export interface TreeViewProps {
  tree: PluginAnyTree;
  /** The revision the tree is of (plugin.view.tree `revision`): 1 when it does not say. */
  revision?: number;
  /** The plugin and the place the view is of; it stays the same while the view shows. */
  host?: TreeHost;
  /** Sends what the person did to the view's handle; a rejection is shown by what was pressed. */
  onEvent: (event: PluginUiEvent) => void | Promise<void>;
  className?: string;
}

const NO_HOST: TreeHost = { plugin: "", view: "" };

interface Read {
  tree?: LinkedTree;
  header?: PluginViewHeader;
  fill?: boolean;
  problem?: string;
}

function read(given: PluginAnyTree, revision: number, before: LinkedTree | undefined): Read {
  try {
    const tree = upgradeTree(given, revision);
    const problem = treeProblem(tree);
    if (problem !== undefined) return { problem };
    return { tree: linkTree(tree, before), fill: tree.fill, ...(tree.header ? { header: tree.header } : {}) };
  } catch (e) {
    // Parts in parts, deeper than can be drawn.
    return { problem: e instanceof Error ? e.message : String(e) };
  }
}

/** A plugin's view, from its tree. */
export function TreeView({ tree: given, revision = 1, host = NO_HOST, onEvent, className }: TreeViewProps) {
  const [state] = useState(() => new ViewState(host));
  const { tree, header, fill, problem } = useMemo(() => read(given, revision, state.tree), [given, revision, state]);
  // Before the parts are drawn: they show what the person made of the values.
  if (tree) state.adopt(tree);
  const latest = useRef(onEvent);
  latest.current = onEvent;
  const scope = useMemo<ViewScope>(() => ({ state, revision, send: async (e) => latest.current(e) }), [state, revision]);
  const view = useRef<HTMLDivElement>(null);
  const shows = tree !== undefined && (tree.root !== undefined || header !== undefined);
  usePlaceScrolled(view, state, shows ? (tree.root?.key ?? "") : undefined, revision >= 2 && !fill);
  useEffect(() => state.followDrafts(), [state]);
  useEffect(() => {
    if (problem) console.error(`gasho: a plugin's tree cannot be drawn: ${problem}`);
  }, [problem]);
  if (problem !== undefined) return <p className={cn("text-xs text-red-400", className)}>プラグインの画面を描けませんでした。</p>;
  // A tree with no nodes shows nothing.
  if (!shows) return null;
  return (
    <Scope.Provider value={scope}>
      <div ref={view} data-gasho-tree="" className={cn("min-w-0 text-sm text-foreground", revision >= 2 && EVEN, fill && "flex h-full min-h-0 flex-col", className)}>
        {header && <ViewHead header={header} actions={tree.actions} state={state} />}
        {tree.root && <NodeView key={tree.root.slot} node={tree.root} />}
      </div>
      <ViewDialog node={tree.dialog} />
    </Scope.Provider>
  );
}

/** The head of a view in a place that has none of its own. */
function ViewHead({ header, actions, state }: { header: PluginViewHeader; actions: readonly TreeNode[]; state: ViewState }) {
  const back = header.back && destinationOf(header.back, state.host, parseHash(location.hash));
  return (
    <header className="mb-3 flex shrink-0 items-start gap-2">
      {back && (
        <a
          href={back.href}
          aria-label="戻る"
          title="戻る"
          {...(back.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          onClick={(e) => {
            if (forBrowser(e) || !back.route) return;
            e.preventDefault();
            backTo(back.route);
          }}
          className="-ml-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-surface-raised hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden className="size-4" />
        </a>
      )}
      {header.icon && (
        <span className="grid h-6 shrink-0 place-items-center">
          <ToneIcon icon={header.icon} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold tracking-tight break-words">{header.title}</h2>
        {header.subtitle !== undefined && <p className="text-xs break-words text-muted-foreground">{header.subtitle}</p>}
      </div>
      {actions.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5">
          <Nodes nodes={actions} />
        </div>
      )}
    </header>
  );
}
