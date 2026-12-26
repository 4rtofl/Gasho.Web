<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

<p align="center">
  <a href="https://gasho.app">
    <img src="./assets/readme/logo.svg" width="76" height="76" alt="Gasho logo" />
  </a>
</p>

<h1 align="center">Gasho.Web</h1>

<p align="center">
  <strong>The browser-based Gasho client and server (gasho-web), plus the plugin-sdk for Gasho plugins.</strong>
</p>

<p align="center">
  <a href="https://github.com/4rtofl/Gasho.Web/releases"><img src="https://img.shields.io/github/v/release/4rtofl/Gasho.Web?label=release&color=08C" alt="Latest release" /></a>
  <img src="https://img.shields.io/badge/license-MPL--2.0-08C" alt="License: MPL-2.0" />
  <img src="https://img.shields.io/badge/Web%20%7C%20PWA-4493F8" alt="Web / PWA" />
  <a href="https://github.com/4rtofl/Gasho.Web"><img src="https://img.shields.io/github/stars/4rtofl/Gasho.Web?style=flat&label=%E2%98%85&color=08C" alt="GitHub stars" /></a>
</p>

<p align="center">
  <sub><a href="./README.md">日本語</a> · <strong>English</strong></sub>
</p>

<p align="center">
  <a href="https://gasho.app/download/"><strong>Download the app (ja)</strong></a> ·
  <a href="https://gasho.app/start/">Try in browser (ja)</a> ·
  <a href="https://gasho.app/docs/">Docs (ja)</a> ·
  <a href="https://gasho.app">Website</a> ·
  <a href="https://github.com/4rtofl/Gasho.Epic/issues">Issues</a>
</p>

<p align="center">
  <img src="./assets/readme/hero-en.webp" width="100%" alt="Illustration of gasho-web in a browser, with the Kanban plugin showing worktrees and pull requests in columns" />
</p>

> [!IMPORTANT]
> Gasho.Web (gasho-web) has been retired. Please use the desktop app, Gasho Canary ([4rtofl/Gasho.GPUI](https://github.com/4rtofl/Gasho.GPUI)), from now on ([4rtofl/Gasho.Epic#1020](https://github.com/4rtofl/Gasho.Epic/issues/1020)).
>
> - To install the app, see [Moving to the app](#moving-to-the-app)
> - To stop an installed gasho-web, see [Stopping gasho-web](#stopping-gasho-web)
> - `https://gasho.4rtofl.org/web/install.sh` no longer installs anything

**gasho-web** is a browser interface for viewing and controlling AI coding agent sessions, together with the server that serves it. It works with the Gasho server (`gasho-hub`) and serves the interface on port 7740 by default.

To try Gasho without installing anything, open the [browser demo](https://gasho.app/start/) (ja) on the official site. Its sample screen takes you from sending a prompt to getting a PR.

## Features

- **Control sessions from your browser.** Read conversations, send prompts, and respond to permission requests, questions, and plan approvals.
- **Inspect the working folder.** Open files and the commit graph from a session.
- **Open plugin views.** Plugins from [Gasho.Plugins](https://github.com/4rtofl/Gasho.Plugins), such as Kanban, show their views in the browser.
- **PWA and notifications.** Add it to your home screen, and receive push notifications in supported browsers.
- **An SDK for writing plugins.** `plugin-sdk` (`@4rtofl/gasho-plugin-sdk`) includes types, Gasho components, and the `gasho-plugin build` command.

## Moving to the app

1. Download the file for your computer from the [latest Gasho.GPUI release](https://github.com/4rtofl/Gasho.GPUI/releases/latest). A smartphone app is not available yet.

   | Computer | File | How to open |
   |---|---|---|
   | Mac (Apple Silicon) | [`gasho-gpui-darwin-arm64.zip`](https://github.com/4rtofl/Gasho.GPUI/releases/latest/download/gasho-gpui-darwin-arm64.zip) | Unzip, move "Gasho Canary" to the Applications folder, and open it |
   | Windows (x64) | [`gasho-gpui-windows-x64.zip`](https://github.com/4rtofl/Gasho.GPUI/releases/latest/download/gasho-gpui-windows-x64.zip) | Unzip into the folder where you want to keep it and open `gasho-gpui.exe`. If SmartScreen blocks it, choose "More info", then "Run anyway" |
   | Linux (x64, Ubuntu 22.04 or later) | [`gasho-gpui-linux-x64.tar.gz`](https://github.com/4rtofl/Gasho.GPUI/releases/latest/download/gasho-gpui-linux-x64.tar.gz) | Extract into the folder where you want to keep it and run `gasho-gpui`. Requires `libxkbcommon-x11-0` and a Vulkan driver |

2. Open the app and enter the Gasho server URL (usually `http://<Gasho server machine>:7742`) and a pairing code. You can get a code from the 端末 (Devices) screen in gasho-web, or by running `gasho-hub pair` on the Gasho server machine.

## Stopping gasho-web

Once you have confirmed that the app works, stop gasho-web in this order.

1. First, update the Gasho server (gasho-hub) to the latest version from the 端末 (Devices) screen in gasho-web. If you stop gasho-web while gasho-hub is still on an old version, any gasho-daemon or app registered through port 7740 can no longer connect. The new gasho-hub takes over port 7740 once it is free.
2. Confirm that the new gasho-hub works properly. The commands below also delete gasho-web's files, so after running them you can no longer roll gasho-hub back to 1.128.0 or earlier. Those versions cannot confirm their startup without gasho-web.
3. Run the commands below on the machine running gasho-web. They stop gasho-web, keep it from starting again after a reboot, and delete its installed files.

The commands do not delete `~/.config/gasho/web.env`, because gasho-hub reads `GASHO_HUB_URL` from it if it is set there. If you want to delete the file, first copy the `GASHO_HUB_URL` line to `~/.config/gasho/hub.env`.

If you installed with a custom `GASHO_WEB_HOME`, `XDG_DATA_HOME`, or `XDG_CONFIG_HOME`, adjust the paths in the commands.

### Linux

```sh
systemctl --user disable --now gasho-web
rm -f ~/.config/systemd/user/gasho-web.service ~/.config/systemd/user/gasho-web.service.bak
systemctl --user daemon-reload
rm -rf ~/.local/share/gasho/web ~/.local/bin/gasho-web
```

### Mac

```sh
launchctl bootout gui/$(id -u)/local.gasho.web
rm -f ~/Library/LaunchAgents/local.gasho.web.plist ~/Library/LaunchAgents/local.gasho.web.plist.bak
rm -rf ~/.local/share/gasho/web ~/.local/bin/gasho-web ~/Library/Logs/gasho-web.log
```

## Documentation

The official documentation is in Japanese.

- [Getting Started](https://gasho.app/docs/) (ja): from installing Gasho to your first prompt
- [Basic Usage](https://gasho.app/docs/usage/) (ja): using the app after you move to it
- [Plugins](https://gasho.app/plugins/) (ja): the catalog and how to write your own
- [FAQ](https://gasho.app/faq/) (ja) / [Troubleshooting](https://gasho.app/docs/troubleshooting/) (ja)

## Development & Contributing

Issues and the rules shared by all repositories are in [4rtofl/Gasho.Epic](https://github.com/4rtofl/Gasho.Epic). The documents below are in Japanese.

- Contribution rules and required checks: [CONTRIBUTING.md](./CONTRIBUTING.md)
- Repository layout, building, `gasho-web` settings and updates, and E2E tests: [docs/development.md](./docs/development.md)
- Releasing `gasho-web` and publishing the plugin SDK: [docs/release.md](./docs/release.md)
- The Cloudflare Worker for distribution: [infra/install/README.md](./infra/install/README.md)

## License

Licensed under the [Mozilla Public License 2.0 (MPL-2.0)](./LICENSE). For the licenses of the bundled font, icons, sound, and logo, see [REUSE.toml](./REUSE.toml) and [LICENSES/](./LICENSES/).
