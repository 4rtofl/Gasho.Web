// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A stand-in for Better WorktreeList (4rtofl/Gasho.Plugins), whose groupings Gasho took in (4rtofl/Gasho.Epic#219):
// Gasho does not load it. Were it loaded, the menu would offer its groupings beside Gasho's, and they would show
// headings of their own.
const { modules } = globalThis.__gasho;
const sdk = modules["@gasho/plugin-sdk"];

const useOne = ({ worktrees }) => [{ id: "plugin", title: "プラグインの分け方", worktrees: worktrees.map((w) => ({ key: w.key })) }];

export default sdk.definePlugin({
  worktreeGroupings: [
    { id: "repo", label: "リポジトリごと", useCategories: useOne },
    { id: "status", label: "作業中・待機中", useCategories: useOne },
  ],
});
