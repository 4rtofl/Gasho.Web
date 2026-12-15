// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A stand-in for Worktree Status (4rtofl/Gasho.Plugins), whose grouping Gasho took in (4rtofl/Gasho.Epic#221): Gasho
// does not load it. Were it loaded, the menu would offer its grouping beside Gasho's, with a heading of its own.
const { modules } = globalThis.__gasho;
const sdk = modules["@gasho/plugin-sdk"];

const useOne = ({ worktrees }) => [{ id: "plugin", title: "プラグインの見出し", worktrees: worktrees.map((w) => ({ key: w.key })) }];

export default sdk.definePlugin({ worktreeGroupings: [{ id: "manual", label: "手で決めた状態", useCategories: useOne, useOnMove: () => async () => {} }] });
