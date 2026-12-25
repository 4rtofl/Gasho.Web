// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The install.sh of the retired gasho-web (Gasho.Epic#1020): it installs nothing, says what to use instead, and ends
// with 1. It uses only what sh itself has, so it cannot change anything on the machine.

const APP = "https://github.com/4rtofl/Gasho.GPUI/releases/latest/download";

const LINES = [
	"Gasho.Web は終了しました。何も入れていません。",
	"",
	"代わりに、パソコン用のアプリ Gasho Canary を使ってください。",
	"次のファイルを落として展開し、開きます。",
	`  Mac（Apple シリコン）: ${APP}/gasho-gpui-darwin-arm64.zip`,
	`  Windows（x64）:        ${APP}/gasho-gpui-windows-x64.zip`,
	`  Linux（x64）:          ${APP}/gasho-gpui-linux-x64.tar.gz`,
	"",
	"入っている gasho-web の止め方:",
	"  https://github.com/4rtofl/Gasho.Web#gasho-web-の止め方",
];

export const RETIRED_INSTALL_SH = `#!/bin/sh
# gasho-web is retired: this installs nothing (https://github.com/4rtofl/Gasho.Web).
printf '%s\\n' ${LINES.map((l) => `'${l}'`).join(" \\\n  ")} >&2
exit 1
`;
