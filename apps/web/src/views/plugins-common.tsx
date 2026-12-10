// What both forms of the plugins screen use: the list (views/plugins.tsx) and the grid of cards (the Beta feature
// plugins-card-grid, views/plugins-grid.tsx).
import type { CatalogPlugin, PluginCatalog, PluginDaemonState, PluginInfo, PluginPermission } from "@gasho/protocol";
import { ConfirmUpdateAll, useUpdateAll } from "@/components/update-all";
import { ABSORBED_NOTE, isAbsorbed } from "@/lib/absorbed-plugins";
import { relativeTime } from "@/lib/format";
import { PERMISSION_NAMES } from "@/lib/plugins-grid";
import { sendPluginCommand } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { usePluginRegistry } from "@/plugins/registry";
import { useSessionListMode } from "@/plugins/session-list";
import { enabledThemes } from "@/plugins/theme";

export const STATE: Record<PluginDaemonState, { label: string; className: string; dot: string }> = {
  running: { label: "動いている", className: "text-emerald-400", dot: "bg-emerald-400" },
  stopped: { label: "起動中", className: "text-muted-foreground", dot: "bg-muted-foreground" },
  off: { label: "動かさない", className: "text-muted-foreground", dot: "bg-muted-foreground" },
  old: { label: "gasho-daemon が古い", className: "text-amber-400", dot: "bg-amber-400" },
  failed: { label: "失敗", className: "text-red-400", dot: "bg-red-400" },
  offline: { label: "オフライン", className: "text-muted-foreground", dot: "bg-muted-foreground/50" },
};

/** Adding or updating fetches the plugin's file first (the Gasho server gives up after 2 minutes). */
export const INSTALL_WAIT_MS = 150_000;

export const permissionsText = (permissions: readonly PluginPermission[] | undefined) =>
  permissions && permissions.length > 0 ? `権限：${permissions.map((p) => PERMISSION_NAMES[p] ?? p).join("、")}` : undefined;

export const needsApi = (api: string) => `この Gasho では使えません（プラグインの API ${api} が要ります）。`;

/** Which repository the catalog is read from, when it was last read, and why it could not be read. */
export function CatalogStatus({ catalog }: { catalog: PluginCatalog | undefined }) {
  const now = useNow();
  if (!catalog) return <p className="text-sm text-muted-foreground">Gasho サーバーに入っているプラグインです。</p>;
  const rel = catalog.checkedAt ? relativeTime(catalog.checkedAt, now) : undefined;
  const when = rel === "たった今" ? rel : `${rel}に`;
  // After a failure, the list shown is the one read before (if any).
  const note = catalog.loading ? "（読んでいます…）" : !rel ? "" : catalog.error ? `（${when}読んだもの）` : `（${when}確認）`;
  return (
    <div className="space-y-0.5">
      <p className="text-sm text-muted-foreground">
        {catalog.repo} の一覧{note}
      </p>
      {catalog.error && <p className="text-xs text-red-400">一覧を読めませんでした：{catalog.error}</p>}
    </div>
  );
}

/**
 * Why an installed plugin is not used in full: Gasho took it in, or a theme or a session list that another one's stands
 * in for.
 */
export function usePluginNote(): (info: PluginInfo) => string | undefined {
  const { infos, parts } = usePluginRegistry();
  const [themeInUse, ...othersEnabled] = enabledThemes(infos);
  // The sidebar's session list is the first such plugin's (P17); another's is not used. While it shows, the worktrees'
  // groupings (P18) are not used either.
  const [listInUse, ...otherLists] = parts.filter((p) => p.def.sessionList);
  const listMode = useSessionListMode();
  return (info) =>
    // One that Gasho took in (lib/absorbed-plugins): its web part is not loaded, enabled or not.
    isAbsorbed(info.id)
      ? ABSORBED_NOTE
      : themeInUse && othersEnabled.some((t) => t.id === info.id)
        ? `テーマが2つ以上有効です。当てているのは ${themeInUse.manifest.name} です。使わないテーマを無効にしてください。`
        : listInUse && otherLists.some((p) => p.info.id === info.id)
          ? `サイドバーのセッションの一覧を決めるプラグインが2つ以上有効です。使っているのは ${listInUse.info.manifest.name} の一覧です。`
          : listInUse && listMode.kind !== "gasho" && parts.some((p) => p.info.id === info.id && p.def.worktreeGroupings?.length && !p.def.sessionList)
            ? `${listInUse.info.manifest.name} がサイドバーをセッションの一覧にしているので、worktree の分け方は使っていません。`
            : undefined;
}

/** 「すべて更新」 of plugins: updates them one after another to the catalog's version (`updates`, by id). */
export function usePluginUpdateAll(updates: Map<string, CatalogPlugin>) {
  return useUpdateAll(async ({ id }) => {
    const version = updates.get(id)?.version;
    const r = await sendPluginCommand({ type: "plugin.update", plugin: id }, INSTALL_WAIT_MS);
    return r.ok ? undefined : `${version ? `${version} に` : ""}更新できませんでした。${r.error ?? ""}`;
  });
}

/** What 「すべて更新」 asks before it updates `updatable` to their versions in `updates`. */
export function ConfirmPluginUpdates({
  updatable,
  updates,
  onClose,
  onConfirm,
}: {
  updatable: PluginInfo[];
  updates: Map<string, CatalogPlugin>;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmUpdateAll
      title={`${updatable.length} 個のプラグインを更新しますか？`}
      items={updatable.map((info) => ({
        id: info.id,
        label: (
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">{info.manifest.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {info.manifest.version ? `${info.manifest.version} → ` : ""}
              {updates.get(info.id)?.version}
            </span>
          </span>
        ),
        detail: permissionsText(updates.get(info.id)?.permissions),
      }))}
      notes={[
        "1つずつ順に、GashoPlugins の新しいバージョンを取ってきて入れ替えます。入れ替えると、開いている画面と gasho-daemon で、すぐに新しいバージョンが動きます。",
        "うまくいかなかったプラグインはそのままにして、残りを続けます。",
        "この画面を離れると、そのとき更新しているプラグインのあとは更新しません。",
      ]}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
