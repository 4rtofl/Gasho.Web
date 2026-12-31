<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

# Gasho.Web

**日本語** · [English](./README.en.md)

Gasho をブラウザーから使う画面 gasho-web と、プラグイン向けの plugin-sdk の記録です。**記録用のリポジトリで、今は使いません。** gasho-web は終了し（[4rtofl/Gasho.Epic#1020](https://github.com/4rtofl/Gasho.Epic/issues/1020)）、このリポジトリでは、もう変更もリリースもしません。Issue・PR・コミット・タグ・リリースは、記録としてそのまま残します。

- 画面の移り先：パソコン用のアプリ Gasho Canary（[4rtofl/Gasho.GPUI](https://github.com/4rtofl/Gasho.GPUI)）。入れ方は、下の「[アプリへの移り方](#アプリへの移り方)」
- 入っている gasho-web の止め方：下の「[gasho-web の止め方](#gasho-web-の止め方)」。gasho-web を新しく入れること（`https://gasho.4rtofl.org/web/install.sh`）は、もうしないでください
- Issue：このリポジトリではなく、[4rtofl/Gasho.Epic](https://github.com/4rtofl/Gasho.Epic/issues) に立てます

## アプリへの移り方

1. [Gasho.GPUI の最新のリリース](https://github.com/4rtofl/Gasho.GPUI/releases/latest)から、パソコンに合うファイルを落とします。スマートフォン用のアプリは、まだ配っていません

   | パソコン | ファイル | 開き方 |
   |---|---|---|
   | Mac（Apple シリコン） | [`gasho-gpui-darwin-arm64.zip`](https://github.com/4rtofl/Gasho.GPUI/releases/latest/download/gasho-gpui-darwin-arm64.zip) | 展開して、「Gasho Canary」をアプリケーションフォルダに入れて開く |
   | Windows（x64） | [`gasho-gpui-windows-x64.zip`](https://github.com/4rtofl/Gasho.GPUI/releases/latest/download/gasho-gpui-windows-x64.zip) | 置いておくフォルダーに展開して、`gasho-gpui.exe` を開く。SmartScreen が止めたら、「詳細情報」の「実行」を押す |
   | Linux（x64、Ubuntu 22.04 以降） | [`gasho-gpui-linux-x64.tar.gz`](https://github.com/4rtofl/Gasho.GPUI/releases/latest/download/gasho-gpui-linux-x64.tar.gz) | 置いておくフォルダーに展開して、`gasho-gpui` を動かす。`libxkbcommon-x11-0` と Vulkan のドライバーが要る |

2. アプリを開き、Gasho サーバーの URL（ふつうは `http://<Gasho サーバーのマシン>:7742`）と登録コードを入力します。登録コードは、gasho-web の「端末」の画面か、Gasho サーバーのマシンで `gasho-hub pair` を流すと出ます

## gasho-web の止め方

アプリで使えるのを確かめてから、次の順に止めます。

1. 先に、Gasho サーバー（gasho-hub）を最新の版に更新します（gasho-web の「端末」の画面から）。古い版のまま gasho-web を止めると、ポート 7740 で登録した gasho-daemon やアプリがつながらなくなります。新しい gasho-hub は、空いた 7740 を引き取ります
2. 新しい gasho-hub で問題が無いのを確かめます。次のコマンドは gasho-web のファイルも消すので、流すと、gasho-hub を 1.128.0 以前の版に戻せなくなります（その版は、gasho-web が無いと起動を確定できません）
3. gasho-web を動かしているマシンで、下のコマンドを流します。gasho-web が止まり、マシンを起動し直しても始まらなくなり、置いたファイルが消えます

`~/.config/gasho/web.env` は消しません。`GASHO_HUB_URL` を書いてあると、gasho-hub がそれを読むためです。消したいときは、先に `GASHO_HUB_URL` の行を `~/.config/gasho/hub.env` に写してください。

`GASHO_WEB_HOME`・`XDG_DATA_HOME`・`XDG_CONFIG_HOME` を変えて入れたときは、コマンドの中の場所を読み替えてください。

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

## 消してはいけないもの

画面は終了しましたが、次の 2 つは今も使われています。

- **`web-v*` のリリースとタグ**：gasho-web の tarball・`manifest.json`・`install.sh` の置き場です
- **`https://gasho.4rtofl.org/web/` の配信の Worker**（Cloudflare の `gasho-web-install`）：上のリリースを返します。コードは [infra/install](./infra/install/README.md) にあります

公開済みの gasho-hub 1.2.0〜1.128.0 は、自分を更新するたびに `/web/latest.json` とその tarball を読み、取れないと更新をやめます。どちらかを消すと、これらの版の gasho-hub が新しい版に上がれなくなります。Worker はこのリポジトリのリリースをトークンなしで読むので、リポジトリを消すことも、非公開にすることもできません。

## ここに残っているもの

| 場所 | 中身 |
|---|---|
| [`apps/web`](./apps/web) | gasho-web の画面（React と Vite）。今は [4rtofl/Gasho.GPUI](https://github.com/4rtofl/Gasho.GPUI) を使う |
| [`go`](./go) | gasho-web のサーバー（Go）。ビルドした画面を返して常駐する |
| [`packages/plugin-sdk`](./packages/plugin-sdk) | TypeScript でプラグインを書くための SDK（`@4rtofl/gasho-plugin-sdk`） |
| [`packages/protocol`](./packages/protocol) | 画面・Gasho サーバー・gasho-daemon がやりとりする型の写し |
| [`e2e`](./e2e) | Playwright の E2E テスト |
| [`infra/install`](./infra/install) | 配信の Worker のコード。Worker は今も動いている（上の「[消してはいけないもの](#消してはいけないもの)」） |
| [`scripts`](./scripts)・[`.github/workflows`](./.github/workflows) | ビルド・リリース・CI |
| [`docs`](./docs) | 開発していたときの文書。[開発](./docs/development.md)と[リリース](./docs/release.md) |
| [`assets/readme`](./assets/readme) | 前の README の画像 |

貢献の決まりだった [CONTRIBUTING.md](./CONTRIBUTING.md) も、記録として残しています。

## ライセンス

[Mozilla Public License 2.0 (MPL-2.0)](./LICENSE) で公開しています。同梱しているフォント・アイコン・音とロゴのライセンスは、[REUSE.toml](./REUSE.toml) と [LICENSES/](./LICENSES/) を参照してください。
