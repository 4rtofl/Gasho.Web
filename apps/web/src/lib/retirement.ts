// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What this last version says of Gasho.Web's end (4rtofl/Gasho.Epic#1020): the app to use instead, and the commands that
// stop gasho-web, which are README.md's (「gasho-web の止め方」; retirement.test.tsx keeps them the same, and
// scripts/check-install.sh runs those).

/** Whether this browser closed the notice (lib/flag). */
export const RETIREMENT_CLOSED_KEY = "gasho.retirementClosed";

const DOWNLOAD = "https://github.com/4rtofl/Gasho.GPUI/releases/latest/download";

/** Gasho Canary for each system, as Gasho.GPUI's releases have it. */
export const APPS: readonly { system: string; file: string; url: string; open: string }[] = [
  {
    system: "Mac（Apple シリコン）",
    file: "gasho-gpui-darwin-arm64.zip",
    open: "展開して、「Gasho Canary」をアプリケーションフォルダに入れて開きます。",
  },
  {
    system: "Windows（x64）",
    file: "gasho-gpui-windows-x64.zip",
    open: "置いておくフォルダーに展開して、gasho-gpui.exe を開きます。SmartScreen が止めたら、「詳細情報」の「実行」を押します。",
  },
  {
    system: "Linux（x64、Ubuntu 22.04 以降）",
    file: "gasho-gpui-linux-x64.tar.gz",
    open: "置いておくフォルダーに展開して、gasho-gpui を動かします。libxkbcommon-x11-0 と Vulkan のドライバーが要ります。",
  },
].map((a) => ({ ...a, url: `${DOWNLOAD}/${a.file}` }));

/** The commands that stop gasho-web, keep it from starting with the machine, and remove its files. web.env stays:
 * gasho-hub reads the GASHO_HUB_URL written there. */
export const STOP_COMMANDS = {
  linux: `systemctl --user disable --now gasho-web
rm -f ~/.config/systemd/user/gasho-web.service ~/.config/systemd/user/gasho-web.service.bak
systemctl --user daemon-reload
rm -rf ~/.local/share/gasho/web ~/.local/bin/gasho-web`,
  mac: `launchctl bootout gui/$(id -u)/local.gasho.web
rm -f ~/Library/LaunchAgents/local.gasho.web.plist ~/Library/LaunchAgents/local.gasho.web.plist.bak
rm -rf ~/.local/share/gasho/web ~/.local/bin/gasho-web ~/Library/Logs/gasho-web.log`,
} as const;
