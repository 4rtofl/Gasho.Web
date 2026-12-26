<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

<p align="center">
  <a href="https://gasho.app">
    <img src="./assets/readme/logo.svg" width="76" height="76" alt="Gasho ロゴ" />
  </a>
</p>

<h1 align="center">Gasho.Web</h1>

<p align="center">
  <strong>ブラウザーから Gasho を使う画面 gasho-web と、プラグイン向けの plugin-sdk</strong>
</p>

<p align="center">
  <a href="https://github.com/4rtofl/Gasho.Web/releases"><img src="https://img.shields.io/github/v/release/4rtofl/Gasho.Web?label=release&color=08C" alt="最新リリース" /></a>
  <img src="https://img.shields.io/badge/license-MPL--2.0-08C" alt="License: MPL-2.0" />
  <img src="https://img.shields.io/badge/Web%20%7C%20PWA-4493F8" alt="Web / PWA" />
  <a href="https://github.com/4rtofl/Gasho.Web"><img src="https://img.shields.io/github/stars/4rtofl/Gasho.Web?style=flat&label=%E2%98%85&color=08C" alt="GitHub stars" /></a>
</p>

<p align="center">
  <sub><strong>日本語</strong> · <a href="./README.en.md">English</a></sub>
</p>

<p align="center">
  <a href="https://gasho.app/download/"><strong>アプリをダウンロード</strong></a> ·
  <a href="https://gasho.app/start/">ブラウザーで試す</a> ·
  <a href="https://gasho.app/docs/">ドキュメント</a> ·
  <a href="https://gasho.app">公式サイト</a> ·
  <a href="https://github.com/4rtofl/Gasho.Epic/issues">Issues</a>
</p>

<p align="center">
  <img src="./assets/readme/hero-ja.webp" width="100%" alt="gasho-web をブラウザーで開き、カンバンのプラグインで worktree と Pull request を列に並べた画面のイメージ" />
</p>

> [!IMPORTANT]
> Gasho.Web（gasho-web）は終了しました。これからは、パソコン用のアプリ Gasho Canary（[4rtofl/Gasho.GPUI](https://github.com/4rtofl/Gasho.GPUI)）を使ってください（[4rtofl/Gasho.Epic#1020](https://github.com/4rtofl/Gasho.Epic/issues/1020)）。
>
> - アプリの入れ方：下の「[アプリへの移り方](#アプリへの移り方)」
> - 入っている gasho-web の止め方：下の「[gasho-web の止め方](#gasho-web-の止め方)」
> - `https://gasho.4rtofl.org/web/install.sh` は、もう何も入れません

**gasho-web** は、AI コーディングエージェントのセッションをブラウザーで見て操作する画面と、その画面を返すサーバーです。Gasho サーバー（`gasho-hub`）と組み合わせて動き、既定ではポート 7740 で画面を開けます。

インストールせずに Gasho の操作を試すには、公式サイトの[ブラウザー体験](https://gasho.app/start/)を使います。見本の画面で、指示を送ってから PR ができるまでを体験できます。

## 主な特徴

- **ブラウザーでセッションを操作できる。** 会話を読んで指示を送り、権限の確認・質問・計画の承認にも画面から答えられます。
- **作業フォルダーの中身を確かめられる。** セッションの画面から、ファイルとコミットグラフを開けます。
- **プラグインの画面を開ける。** カンバンなど、[Gasho.Plugins](https://github.com/4rtofl/Gasho.Plugins) のプラグインの画面をブラウザーの中に表示します。
- **PWA と通知に対応。** ホーム画面に追加でき、対応するブラウザーではプッシュ通知を受け取れます。
- **プラグインを書くための SDK。** `plugin-sdk`（`@4rtofl/gasho-plugin-sdk`）に、型、Gasho の部品、ビルドのコマンド `gasho-plugin build` が入っています。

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

## ドキュメント

- [クイックスタート](https://gasho.app/docs/)：Gasho の導入から最初の指示まで
- [アプリの基本操作](https://gasho.app/docs/usage/)：アプリに移ったあとの使い方
- [プラグイン](https://gasho.app/plugins/)：カタログと自作の案内
- [よくある質問](https://gasho.app/faq/) / [トラブルシューティング](https://gasho.app/docs/troubleshooting/)

## 開発・コントリビュート

Issue の管理と全リポジトリ共通の決まりは [4rtofl/Gasho.Epic](https://github.com/4rtofl/Gasho.Epic) にあります。

- 貢献のルールと必須のチェック：[CONTRIBUTING.md](./CONTRIBUTING.md)
- リポジトリの構成、ビルド、`gasho-web` の設定と更新、E2E テスト：[docs/development.md](./docs/development.md)
- `gasho-web` のリリースとプラグインの SDK の公開：[docs/release.md](./docs/release.md)
- 配信用の Cloudflare Worker：[infra/install/README.md](./infra/install/README.md)

## ライセンス

[Mozilla Public License 2.0 (MPL-2.0)](./LICENSE) で公開しています。同梱しているフォント・アイコン・音とロゴのライセンスは、[REUSE.toml](./REUSE.toml) と [LICENSES/](./LICENSES/) を参照してください。
