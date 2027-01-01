<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

# Gasho.Web

[日本語](./README.md) · **English**

A record of gasho-web, the browser-based Gasho client, and of plugin-sdk for Gasho plugins. **This repository is kept as a record and is no longer in use.** gasho-web has been retired ([4rtofl/Gasho.Epic#1020](https://github.com/4rtofl/Gasho.Epic/issues/1020)), and nothing more will be changed or released here. The issues, pull requests, commits, tags, and releases stay as they are, as a record.

- Where the client went: the desktop app, Gasho Canary ([4rtofl/Gasho.GPUI](https://github.com/4rtofl/Gasho.GPUI)). To install it, see [Moving to the app](#moving-to-the-app)
- To stop an installed gasho-web, see [Stopping gasho-web](#stopping-gasho-web). Please do not install gasho-web anew (`https://gasho.4rtofl.org/web/install.sh`)
- Issues: open them in [4rtofl/Gasho.Epic](https://github.com/4rtofl/Gasho.Epic/issues), not in this repository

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

## What must not be deleted

The client is retired, but these two are still in use.

- **The `web-v*` releases and tags**, which hold gasho-web's tarballs, `manifest.json`, and `install.sh`
- **The Worker that serves `https://gasho.4rtofl.org/web/`** (`gasho-web-install` on Cloudflare), which returns those releases. Its code is in [infra/install](./infra/install/README.md) (ja)

Each time a published gasho-hub from 1.2.0 to 1.128.0 updates itself, it reads `/web/latest.json` and the tarball it names, and gives up the update if it cannot get them. If either of the two is deleted, those versions of gasho-hub can no longer move to a newer one. The Worker reads this repository's releases without a token, so the repository must not be deleted or made private either.

## What is left here

The documents linked below are in Japanese.

| Location | Contents |
|---|---|
| [`apps/web`](./apps/web) | gasho-web's screens (React and Vite). Use [4rtofl/Gasho.GPUI](https://github.com/4rtofl/Gasho.GPUI) now |
| [`go`](./go) | gasho-web's server (Go), which runs as a service and serves the built screens |
| [`packages/plugin-sdk`](./packages/plugin-sdk) | The SDK for writing plugins in TypeScript (`@4rtofl/gasho-plugin-sdk`) |
| [`packages/protocol`](./packages/protocol) | A copy of the types that the client, the Gasho server, and gasho-daemon exchange |
| [`e2e`](./e2e) | Playwright E2E tests |
| [`infra/install`](./infra/install) | The code of the Worker, which is still running (see [What must not be deleted](#what-must-not-be-deleted)) |
| [`scripts`](./scripts), [`.github/workflows`](./.github/workflows) | Building, releasing, and CI |
| [`docs`](./docs) | Documents from when this was developed: [development](./docs/development.md) and [releases](./docs/release.md) |
| [`assets/readme`](./assets/readme) | Images from the previous README |

[CONTRIBUTING.md](./CONTRIBUTING.md), which held the contribution rules, is also kept as a record.

## License

Licensed under the [Mozilla Public License 2.0 (MPL-2.0)](./LICENSE). For the licenses of the bundled font, icons, sound, and logo, see [REUSE.toml](./REUSE.toml) and [LICENSES/](./LICENSES/).
