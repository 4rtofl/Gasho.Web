// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Never finishes loading (import() never settles): the screen gives up after 15 seconds.
await new Promise(() => {});
export default {};
