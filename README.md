<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

# Gasho.Web

> [!IMPORTANT]
> Gasho.Web（gasho-web）は終了しました。これからは、パソコン用のアプリ Gasho Canary（[4rtofl/Gasho.GPUI](https://github.com/4rtofl/Gasho.GPUI)）を使ってください（4rtofl/Gasho.Epic#1020）。
>
> - アプリの入れ方：下の「[アプリへの移り方](#アプリへの移り方)」
> - 入っている gasho-web の止め方：下の「[gasho-web の止め方](#gasho-web-の止め方)」
> - `https://gasho.4rtofl.org/web/install.sh` は、もう何も入れません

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

## このリポジトリ

[Gasho](https://github.com/4rtofl/Gasho) の画面（gasho-web）、プラグインの SDK（`@4rtofl/gasho-plugin-sdk`）、画面を実際のブラウザーで動かす E2E テストを置くリポジトリ。Gasho サーバー（gasho-hub）は 4rtofl/Gasho.Hub に、gasho-daemon は 4rtofl/Gasho.Daemon にある（もとは、どれも旧モノレポの 4rtofl/Gasho.Legacy にあった）。

| 場所 | 中身 |
|---|---|
| `apps/web` | Gasho の画面（React と Vite）。Gasho サーバーが配る |
| `go` | gasho-web：ビルドした画面を返して常駐する Go のプログラム（4rtofl/Gasho.Epic#4 で作っている。下を参照） |
| `packages/plugin-sdk` | プラグインを書くための SDK。型、Gasho の部品、ビルドのコマンド（`gasho-plugin build`） |
| `packages/protocol` | 画面・Gasho サーバー・gasho-daemon がやりとりする型。4rtofl/Gasho.Legacy の `packages/protocol` の写し（下を参照） |
| `e2e` | Playwright の E2E テスト。公開済みの gasho-hub と gasho-daemon を起動して、ビルドした画面を Chromium と WebKit で操作する |

## Gasho から移したこと

旧モノレポ 4rtofl/Gasho.Legacy の main の `3cbef57854c286c84fca5d03974444d7735f223f`（2026-12-03）から、`apps/web`・`packages/plugin-sdk`・`packages/protocol`・`e2e` と、ワークスペースに要るルートのファイル（`package.json`・`package-lock.json`・`tsconfig.base.json`・`.gitignore`）を、`git filter-repo` で履歴ごと移した（4rtofl/Gasho.Web#2、4rtofl/Gasho.Epic#2）。

- 移した履歴は、このリポジトリの最初のコミット（`69d60dd`、LICENSE だけ）の上につないだ。LICENSE は Gasho と同じ MPL 2.0 なので、Gasho からは持ってきていない
- コミットの文の `#123` は Gasho の Issue と PR を指すので、`4rtofl/Gasho#123` に書き換えた。旧モノレポはいまの 4rtofl/Gasho.Legacy なので、コミットの文（直せない）にあるこの形は `4rtofl/Gasho.Legacy#123` に読み替える
- SDK の公開のタグ（`plugin-sdk-v*`）も持ってきた
- `packages/protocol` は写しで、4rtofl/Gasho.Legacy の `packages/protocol` を正とする。届け方が 4rtofl/Gasho.Hub#1 で決まったら、それに置き換える
- 「端末」の画面は、gasho-daemon を Rust 版（1.x、4rtofl/Gasho.Daemon）だけを前提に案内する（4rtofl/Gasho.Web#22）。登録と入れ直しのコマンドは `curl -fsSL https://gasho.4rtofl.org/daemon/install.sh | sh`（登録は後ろに `-s -- --server <Gasho サーバーの URL> --code <コード>`）、1.x どうしの変更は 4rtofl/Gasho.Daemon の `daemon-v<版>` の比較を開く。TypeScript 版（0.x）の working server には 1.x への「更新」ボタンを出さず（npm に 1.x は無い）、install.sh のコマンドを出す

## 開発

Node.js 24 以上で動かす。

```bash
npm ci
npm run typecheck   # 型の検査
npm test            # 単体テスト（画面の部品は Vitest、ほかは node --test）
npm run web:build   # 画面を apps/web/dist にビルドする
npm run web:dev     # Vite。/ws・/api・/plugins・/media は Gasho サーバー（既定は 127.0.0.1:7740、GASHO_HUB_DEV で変える）に中継する
```

### gasho-web（`go/`）

gasho-web は、ビルドした画面（`apps/web/dist`）を返す Go のプログラム（標準ライブラリーだけで作る）。gasho-hub から画面を分けるために作っている（4rtofl/Gasho.Epic#4、4rtofl/Gasho.Web#8）。Go は `go/go.mod` の版を使う。

```bash
cd go
go test ./...
GASHO_WEB_DIST="$PWD/../apps/web/dist" GASHO_WEB_PORT=7750 go run ./cmd/gasho-web
```

| パス | 答え |
|---|---|
| `/web/config.json` | `{"hub":"<gasho-hub の URL>","version":"<gasho-web の版>"}`。画面がつなぐ先。`GASHO_STAGING=1` のときだけ `"staging":{"pr":"<PR の番号>"}` が付く |
| `/.well-known/gasho-hub` | `{"hub":"<gasho-hub の URL>"}`。gasho-daemon・Mobile・GPUI が、覚えた 7740 から gasho-hub を見つけ直すのに使う |
| `/api/`・`/ws`・`/plugins/`・`/media/` | 404 の `{"error":"this is gasho-web","hub":"<gasho-hub の URL>"}`。gasho-hub の口なので、画面は gasho-hub へ直接取りに行く |
| `/web/update` | gasho-web の更新（下の「更新」）。gasho-hub に登録したブラウザーだけ |
| `/web/` の下のほか | 404（gasho-web 自身の口に取っておく） |
| ほか | 画面のファイル。ファイルが無いパスは `index.html`。`assets/` の JS と CSS は、ビルドが横に書いた `.br`・`.gz` を `Accept-Encoding` に合わせて返す（Range つきのときは元のファイル）。ETag は中身のハッシュ |

設定は環境変数か `~/.config/gasho/web.env`（`GASHO_WEB_ENV` で変える。`off` で読まない。1 行に `名前=値`。シェルで決めた値が勝つ）に書く。

| 名前 | 既定 |
|---|---|
| `GASHO_WEB_PORT` | 7740 |
| `GASHO_WEB_HOST` | 0.0.0.0 |
| `GASHO_WEB_DIST` | gasho-web の隣の `web/`（リリースの形） |
| `GASHO_HUB_URL` | 画面を開いたホスト名のまま、ポートを 7742 にした所（`http://`） |
| `GASHO_ALLOW_NETS` | gasho-hub と同じ（LAN だけ。`lan`・`tailscale`・CIDR をカンマで並べる） |
| `GASHO_STAGING` | 無し。`1` で、PR の検証ステージ（4rtofl/Gasho.Epic#614）として動く。`/web/config.json` に `staging` が付き、画面は接続が切れてもつなぎ直さずに「休止中」を出す（「再開する」でページを読み込み直す） |
| `GASHO_STAGING_PR` | 無し。検証ステージの PR の番号。画面の端に、検証ステージの印と並べて出す |

#### 入れ方と常駐

`gasho.4rtofl.org/web/` は、このリポジトリの GitHub Releases を返す Cloudflare Worker（`infra/install`。パスとデプロイの手順は `infra/install/README.md`）。撤退したので（4rtofl/Gasho.Epic#1020）、`/web/install.sh` は何も入れず、代わりのアプリを案内して 1 で終わる。版ごとの `/web/<版>/install.sh` は残っていて、次のように動く。

- 版ごとの install.sh は、このマシンの tarball（`gasho-web-darwin-arm64.tar.gz`・`gasho-web-linux-x64.tar.gz`。`gasho-web` と `web/` が並んで入る）を `<取り先>/<版>/` から取り、書き込まれた SHA-256 と合うかを確かめ、展開して `gasho-web install` を流す。取り先は `GASHO_WEB_RELEASES`（既定 `https://gasho.4rtofl.org/web`）
- `gasho-web install` は、`~/.local/share/gasho/web/versions/<版>/`（`GASHO_WEB_HOME` で変えられる）に置き、`current` をその版へのリンクにし、`~/.local/bin/gasho-web` をリンクし、常駐の設定を書く。常駐の設定は `current/gasho-web start` を起動する
  - Linux：systemd のユーザーのサービス `~/.config/systemd/user/gasho-web.service`
  - Mac：launchd のエージェント `~/Library/LaunchAgents/local.gasho.web.plist`（ログは `~/Library/Logs/gasho-web.log`）
- ポート（7740）をほかのもの（画面を返している今の gasho-hub など）が使っているときは、常駐の設定だけを書いて始めない。空いたら、出てきたコマンド（`systemctl --user start gasho-web` など）か、もう一度 install.sh を流して始める
- 同じ版が入っているところで流すと、常駐が止まっていれば始める（ポートが使われていれば、上と同じ案内を出す）。動いている常駐は、設定のファイルが変わるときだけ起動し直す
- 初めて入れるときに常駐を始められなければ（Linux で `systemctl --user` が systemd につながらないときなど）、`current` と常駐の設定を流す前の形に戻し、理由を出して 1 で終わる。原因を直してもう一度流すと、常駐が始まる
- `gasho-web service install` は常駐の設定を書き直して起動し直す。`gasho-web service print` は常駐の設定を出す
- 別の版が入っているところで流すと、更新と同じく試用で切り替え、確定するか前の版に戻るまで待つ（確定で 0、戻ったら 1、決まらないうちに待ちきれなければ 2）。切り替えの途中で終わったとき（Ctrl-C や SSH の切断など）は、もう一度流すと、切り替えからやり直す

#### 更新

常駐している gasho-web は、画面から更新できる（gasho-hub の更新と同じ形）。画面は `/web/update` を読む。gasho-web はブラウザーが送ってきた Cookie をそのまま gasho-hub の `/api/me` に渡し、登録済みのブラウザーだけに答える（gasho-hub が 401 なら 401、gasho-hub に届かなければ 502）。

- `GET /web/update`：`{version, canUpdate, reason?, command?, installed?, previous?, progress?, failed?, rolledBack?, trialMs?, latest?:{version,hubProtocol}, latestError?, hubProtocol?, blocked?}`。`latest` は最新の版（`<GASHO_WEB_RELEASES>/latest.json`。5 分ごとに調べ直す）。調べられなかったときは `latestError` に理由を書き、前に調べた版があれば `latest` にそれを出して、30 秒後から調べ直す。gasho-hub がチャネル（`/api/health` の `channel`）を言っても読まず、チャネルによらず最新の版を見る（4rtofl/Gasho.Epic#1016）。今の版より古い版は更新として出さない（画面は今の版より新しいときだけ「更新」を出す）。`/api/health` が読めないときは、今の gasho-hub に合わない版を出さないよう、`latest` を出さずに `latestError` に理由を書く。`hubProtocol` は gasho-hub の `/api/health` の protocol（言わない gasho-hub は 1）。最新の版が今の gasho-hub より新しい protocol を要るときは `blocked` に「Gasho サーバーを先に上げてください。」
- `POST /web/update`（`application/json`、同じオリジンから）`{"version":"x.y.z"}`：その版へ更新する（入っている版なら取らずに戻す）。`{"ok":true}` か `{"ok":false,"error":"…"}`。gasho-hub の protocol が足りない版は、取る前に断る
- 更新は、`<版>/manifest.json` を読み、tarball を取って SHA-256 と大きさを確かめ、`versions/<版>/` に置き、`version` を流して確かめてから `current` を切り替え、終了コード 75 で終わる（常駐の仕組みが新しい版を起動し直す）
- 新しい版は試用（`trial.json`）で始まり、`GASHO_WEB_PROBATION_MS`（既定 60 秒）動いて答えたら確定する（`update.json`）。確定する前にもう一度起動されたら（落ちたら）、前の版に戻し、なぜかを `rollback.json` に残す（画面には `rolledBack`）。要らなくなった版は消す
  - `update.json` を書けないとき（ディスクがいっぱいなど）は、確定しない。その版のまま動き、`trial.json` と前の版を残す。前の版に戻す理由にはせず、次に起動したときの試用で確定する。もう一度 install.sh を流しても、起動し直して確定をやり直す
- 画面が開けないときは、`gasho-web service use <版>` で、シェルから同じく試用で切り替えられる

リリースの manifest.json と latest.json の `hubProtocol` は、画面の `build.json` の `hubProtocol.min`（`apps/web/src/lib/protocol-range.ts`）を `pack.ts` が写したもの。

手元でリリースを作って確かめるときは、次のようにする。`check-install.sh` は、install.sh で入れて常駐させ、画面を返すまでを確かめる。HOME・`XDG_*` を一時フォルダーにし、ふだん使っていないポートで流す（Linux では systemd の代わりに `scripts/fake-systemd/` が常駐させる）。

```bash
npm run web:build
node scripts/native.ts      # native/<platform>/gasho-web
node scripts/pack.ts        # dist/release に tarball・manifest.json・install.sh
t=$(mktemp -d) && HOME=$t XDG_CONFIG_HOME=$t/.config XDG_DATA_HOME=$t/.local/share GASHO_WEB_PORT=17740 sh scripts/check-install.sh
```

`check-update.sh` は、リリースを 2 つ（今の版と、同じソースを次の版としてビルドしたもの）を `scripts/serve-releases.ts` で `gasho.4rtofl.org/web/` と同じ形で配り、`scripts/fake-hub.ts`（gasho-hub の代わり）を立て、install.sh で入れたあと `/web/update` で更新・戻る・落ちた版から自分で戻る・install.sh での乗り換え・`service use` を確かめる。

```bash
mkdir -p dist/releases && cp -R dist/release dist/releases/0.1.0
node scripts/next-release.ts 0.1.1   # dist/releases/0.1.1
t=$(mktemp -d) && HOME=$t XDG_CONFIG_HOME=$t/.config XDG_DATA_HOME=$t/.local/share GASHO_WEB_PORT=17740 sh scripts/check-update.sh dist/releases 0.1.0 0.1.1
```

版は `go/internal/version/version.go` の `var Version = "x.y.z"` の 1 行に書き、`scripts/version.ts` が読み書きする。PR では変えない。リリースはビルドのときだけ版を書き込み、main には commit しないので、main の版は古いままでよい（タグが優先）。

リリースは `.github/workflows/release.yml`（起動したときだけ流れる。workflow_dispatch。4rtofl/Gasho.Epic の `infra/release-trigger` の Worker が15分ごとに起動する。Worker のソースは 4rtofl/Gasho.Epic#813 で Gasho.Epic に移した）が `scripts/release.ts` で作る。main の先頭からではなく、4rtofl/Gasho.Epic の main の submodule `Gasho.Web` が指すコミット（gitlink）からだけ出す（4rtofl/Gasho.Epic#232）。このリポジトリの main に PR が入っても、Gasho.Epic の PR がマージされて gitlink が進むまでは出ない。下の版の決まりで次の版があれば、gitlink のコミットにタグ（`web-v<版>`）を打ってタグだけを push し、「gasho-web <版>」のリリースに tarball・manifest.json・install.sh を載せる。main にはコミットを push しない。

- gitlink：`https://api.github.com/repos/4rtofl/Gasho.Epic/contents/Gasho.Web` の `.sha` から読む（`scripts/gitlink.ts`。環境変数 `GASHO_GITLINK_URL` に http(s) の URL か、40 桁の sha か `{"sha": "..."}` を書いたファイルの file: の URL を入れると、そこから読む）。読めなければ何も出さずに止まる
- 変わったか・リリースに入れる PR は、前のタグから gitlink のコミットまでで見る。前のタグが gitlink のコミットの祖先でないとき（移行のときなど）と、gitlink のコミットが gitlink から出す前のもの（`scripts/gitlink.ts` が無い）のときは、何も出さずに成功で終わり、次の起動を待つ
- 出すコミットの Mac の確かめ（`.github/workflows/macos.yml`）が通っているときだけ公開する（`scripts/macos-check.ts`。4rtofl/Gasho.Epic#1549）。落ちていれば何も出さない。まだ終わっていなければ、その回は何も出さず、次の起動で見直す。結果が無ければ（次の push に譲って取り消された、ランナーが付かなかった）、リリースの中で同じ確かめを流し、通ってからビルドして公開する。その結果はコミットのステータス `macOS (release)` に残し、次の起動で流し直さない
- リリースの文に、gitlink を進めた Gasho.Epic の PR と、それが閉じる Issue を書く（GitHub から分かるときだけ）

- 版：x.y は Gasho のアプリで揃える系列に従う。系列は 4rtofl/Gasho.Epic の `versions.json`（`{"series": "1.3", "issue": 6}`。issue はその系列にした Gasho.Epic の Issue）にあり、`https://raw.githubusercontent.com/4rtofl/Gasho.Epic/main/versions.json` から読む（環境変数 `GASHO_SERIES_URL` に URL かファイルのパスを入れると、そこから読む）
  - 系列が前のタグの x.y より新しい：`<系列>.0`。このリポジトリに変更が無くても出す（x が上がるときも同じ）。リリースの文に、系列を上げた Gasho.Epic の Issue を書く
  - 系列が前のタグの x.y と同じ：前のタグから gasho-web に入るもの（`go/`、`apps/web/`、`packages/protocol`、`packages/plugin-sdk`、`package-lock.json`、pack.ts・native.ts・install.sh）が変わっていれば z を上げる。PR のラベル（`enhancement` など）では上げない
  - 系列が前のタグの x.y より古い、または読めない：リリースを止める
  - タグがまだ無いときは source の版（0.1.0）のまま。SDK（`plugin-sdk-v*`）は系列に従わず、自分の版で数える
- 画面は `web-<版>` としてビルドし（`GASHO_WEB_BUILD`）、`scripts/check-release.ts` が tarball・manifest.json（`hubProtocol` を含む）・install.sh を確かめてから公開する
- タグを push したあとで公開に失敗したときは、次の起動がそのタグのコミットに版を書き込んでビルドし、公開する
- Actions の変数 `WEB_PRERELEASE` が `true` のあいだは pre-release。タグの push には secret `RELEASE_DEPLOY_KEY`（書き込みのできる deploy key）を使う

Gasho サーバーにこのリポジトリでビルドした画面を配らせるときは、環境変数 `GASHO_WEB_DIST` に `apps/web/dist` の絶対パスを入れて起動する。

PR と main への push のたびに、GitHub Actions（`.github/workflows/ci.yml`）が Ubuntu で `npm run typecheck`・`npm test`・`npm run web:build` と、`go/` の gofmt・`go vet`・`go test`、Linux の install.sh の確かめ（`scripts/check-install.sh`）と更新の確かめ（`scripts/check-update.sh`）、`gasho.4rtofl.org/web/` の Worker のテスト（`infra/install` の `npm test`）を流す。Mac の install.sh と更新の確かめは、PR では流さず、main への push と手での起動のときに `.github/workflows/macos.yml` が 1 つの job `update (darwin-arm64)` で続けて流す（[CONTRIBUTING.md](CONTRIBUTING.md) の「Mac の確かめ」）。公開済みのパッケージ（GitHub Packages）を使う E2E は、CI では流さない。Go 版の gasho-hub と Rust 版の gasho-daemon で流す E2E（下の「Go 版の gasho-hub・Rust 版の gasho-daemon で流す」）は、`.github/workflows/e2e-rust.yml` が、`e2e/harness/` かその workflow を変えた PR と、手で起動したとき（workflow_dispatch）に流す。テストは 8 台のランナーに分けて流し（`playwright test --shard`）、各台の blob の報告を `e2e/merge.config.ts` で 1 つの HTML の報告と `results.json` にまとめて、artifact の `playwright-report` に上げる。gasho-daemon のビルドと Playwright のブラウザーのキャッシュは、main の run だけが保存する。

### プラグインの SDK の公開

プラグインの SDK（`@4rtofl/gasho-plugin-sdk`）は、このリポジトリの `.github/workflows/release.yml` の `sdk-plan`・`sdk` のジョブが、`scripts/release-sdk.ts` で GitHub Packages に公開する（4rtofl/Gasho.Epic#98。1.33.0 までは 4rtofl/Gasho.Legacy から公開していた）。gasho-web のジョブのあとに流れ、gasho-web と同じく Gasho.Epic の main の gitlink のコミットから出す（gitlink が読めなければ止まり、前のタグが gitlink の祖先でなければ何も出さない）。gasho-web の公開とは別のジョブなので、SDK のジョブが落ちても gasho-web の公開は変わらず、次の起動も止まらない。

- 出すか：SDK に入るもの（`packages/plugin-sdk`・`packages/protocol/src`・`tsconfig.base.json`、それに SDK の `package.json` に写す `apps/web/package.json` のビルドの道具の版）が、前のタグ（`plugin-sdk-v<版>`）から gitlink のコミットまでで変わったときだけ出す。変わっていなければ何も出さない
- 版：gasho-web の系列（`versions.json`）とは別に数える。x はプラグインの API の major（1）で固定。前のタグから gitlink のコミットまでに入った PR に `enhancement` のラベルがあるか、プラグインの API の版（`packages/plugin-sdk/src/exports.js` の `PLUGIN_API`）が変わったら y を上げて z を 0 に、ほかは z を上げる
- 起点：このリポジトリの最新の `plugin-sdk-v*` のタグと、GitHub Packages の公開済みの最新の版の、新しいほうから数える。4rtofl/Gasho.Legacy から移した履歴のタグは 1.32.1 までで、1.33.0 は移したあとに 4rtofl/Gasho.Legacy から出たので、最初の公開は 1.33.0 から数えて 1.34.0 になる（PLUGIN_API が 1.21 から 1.22 に上がったので y を上げる）。何が変わったかは、タグから見る
- 公開済みの版と同じ版は出さない：出す版が GitHub Packages にあれば、plan が止まる
- 版は PR では変えない。公開するときに `packages/plugin-sdk/package.json` と `package-lock.json` にビルドのためだけに書き（commit しない。main の版は古いままでよい）、gitlink のコミットに打ったタグだけを `RELEASE_DEPLOY_KEY` で push してから、`npm publish` する。タグを push したあとで公開に失敗したときは、次の起動がそのタグのコミットに版を書き込んで公開する

SDK のジョブは、Actions の変数 `SDK_RELEASE` が `true` のときだけ流れる。`true` でないあいだは、plan は SDK を見にいかず、GitHub Packages にも問い合わせない。公開を始めるときは、人が次の順でする。

1. GitHub Packages の `@4rtofl/gasho-plugin-sdk` の「Package settings」→「Manage Actions access」に、4rtofl/Gasho.Web を Write で足す（このリポジトリの `GITHUB_TOKEN` で版の一覧を読み、公開するため）
2. 4rtofl/Gasho.Legacy の `release.yml` から SDK の公開が外れた（4rtofl/Gasho.Legacy#401 がマージされた）のを確かめる。同じパッケージを 2 つのリポジトリから出さないため
3. このリポジトリの Actions の変数 `SDK_RELEASE` を `true` にする。次の起動（15分ごと。急ぐなら Release を手で起動する）で、SDK に入るものが変わっていれば公開する

手元で何が出るかを見るときは `node scripts/release-sdk.ts plan`（GitHub Packages を読める npm の設定と `gh` が要る。何も書き換えない）。

### E2E テスト

E2E は、4rtofl/Gasho.Legacy から公開済みの `@4rtofl/gasho-hub` と `@4rtofl/gasho-daemon`（GitHub Packages）を起動する。初回だけ、GitHub Packages から入れられるようにし、ブラウザーを入れる。

```bash
gh auth refresh -s read:packages
npm config set @4rtofl:registry https://npm.pkg.github.com
npm config set //npm.pkg.github.com/:_authToken "$(gh auth token)"
npx playwright install chromium webkit
```

```bash
npm run e2e                         # 画面をビルドしてから、全部のテストを流す
npm run e2e -- --project chromium   # Chromium だけ。後ろに Playwright の引数を付けられる
```

- 起動する版は、移したときの Gasho の版（gasho-hub 0.28.1、gasho-daemon 0.41.0）に固定している（`e2e/harness/gasho.ts`）。テストの始めに `e2e/.gasho/` へ npm で入れる
- 別の版で流すときは `GASHO_E2E_HUB_VERSION`・`GASHO_E2E_DAEMON_VERSION` に版を入れる
- まだ公開していない Gasho の変更で流すときは、`GASHO_E2E_HUB_CLI`・`GASHO_E2E_DAEMON_CLI` に、Node.js で動かすファイル（4rtofl/Gasho.Legacy の clone の `apps/hub/src/cli.ts`・`apps/daemon/src/cli.ts`）を入れる
- テストごとに `/tmp/ge2e-*` に置き場を作り、Gasho サーバーを 127.0.0.1 の空いているポートで起動する。ふだん使う Gasho サーバー・gasho-daemon・Claude Code の設定と会話には触れない

#### Go 版の gasho-hub・Rust 版の gasho-daemon で流す

`GASHO_E2E_HUB_BIN`・`GASHO_E2E_DAEMON_BIN` にバイナリを入れると、公開済みのパッケージの代わりにそれを起動する。片方だけでもよい。もう片方は公開済みのパッケージを使う。

- `GASHO_E2E_HUB_BIN`：4rtofl/Gasho.Hub の Go 版の gasho-hub（1.x。`go/` で `go build ./cmd/gasho-hub`）
- `GASHO_E2E_DAEMON_BIN`：4rtofl/Gasho.Daemon の `gasho-daemon`。リリースの tarball と同じく、同じフォルダーに `gasho-terminal-host` と `claude-plugin/` を置く
- `GASHO_E2E_HUB_VERSIONS`：Gasho サーバーの更新のテストに使う、版を変えてビルドした gasho-hub のフォルダー。`<フォルダー>/1.90.0/gasho-hub` と `<フォルダー>/1.90.1/gasho-hub`（4rtofl/Gasho.Hub の `go/internal/version/version.go` の `var Version` を書き換えてビルドしたもの）。無いと、そのテストは飛ばす

Go 版の gasho-hub のときは、画面を gasho-web が別のポートで配り、画面が gasho-hub へ直接つなぐ（家のマシンと同じ形。`e2e/harness/web.ts`）。gasho-hub には `GASHO_WEB_PORT` で gasho-web のポートを伝え、そのページを受け入れさせる（CORS。4rtofl/Gasho.Hub#28）。

- gasho-web は、テストの始めに `go/` から `e2e/.gasho/gasho-web` にビルドする（go が PATH に要る）。ビルド済みのものは `GASHO_E2E_WEB_BIN` で渡せる
- `GASHO_E2E_WEB=on|off` で、gasho-hub が何であっても、gasho-web を立てるかどうかを決められる。公開済みの TypeScript 版の gasho-hub（0.28.1）は CORS を持たないので、既定では立てない
- Gasho サーバーの更新のテスト（`HubOptions.service`）は、gasho-hub 1.2.0 からの形（画面を同梱しない）で、gasho-web を常駐させて画面を配る（下の「Go 版の gasho-hub との違い」）。TypeScript 版の gasho-hub の更新のテストは、版ごとの画面を gasho-hub が配る形のまま
- `e2e/tests/web-build.spec.ts`（gasho-hub が配る画面のビルドが変わると読み込み直す）は、Go 版の gasho-hub のときは飛ばす。1.2.0 から gasho-hub は画面もそのビルドも持たない
- `e2e/tests/terminal.spec.ts`（プラグインが SDK の `Terminal` で開くセッションのフォルダーのターミナル。2 つのブラウザーで同じ画面を見て打つ、読み込み直す、大量の出力、「終了」）は、端末を中継する Go 版の gasho-hub（1.6.0 から。4rtofl/Gasho.Hub#72）のときだけ流れる。gasho-daemon は偽物（`FakeDaemon`）で、テストの中の小さなシェルが打った文字を返す
- `e2e/tests/web.spec.ts` は、分けて立てたときだけ流れる。画面が gasho-web から開かれて gasho-hub へつなぐこと、`/web/update` が登録したブラウザーにだけ答えることを見る
- gasho-web の更新のテスト（`HubOptions.webService`、`e2e/tests/web-update.spec.ts`）は、gasho-hub の更新のテストと同じ形で、gasho-web を入れて常駐させる（`e2e/harness/web-service.ts`）。`go/` を 0.90.0・0.90.1 の版でビルドし、この checkout の画面と合わせてリリース（tarball と `manifest.json`）を作り、偽の `gasho.4rtofl.org/web/`（`GASHO_WEB_RELEASES`）で配る。古い版の `gasho-web install` でテストの `HOME` に入れ、`web.env` に gasho-hub の URL・ポート・短い試用を書き、偽の systemctl と `service.ts` で起動する。版ずれの案内（`/api/health` の `protocol` を変えて返す）から「端末」の画面へ移り、更新・試用・前の版に戻すまでを見る。Linux でだけ流れる
- `e2e/tests/reactions.spec.ts`（Reactions。4rtofl/Gasho.Epic#823）は、Go 版の gasho-hub と Rust 版の gasho-daemon のときだけ流れる。gasho-daemon をエージェントのモック（`GASHO_MOCK_AGENTS`。4rtofl/Gasho.Daemon の `docs/mock-agents.md`）つきで起動し、見本の Reaction とその記録、`/mock:reaction` を使う。画面は Beta の設定によらず Reactions を出す（4rtofl/Gasho.Epic#1016）。Reactions を中継しない gasho-hub（4rtofl/Gasho.Hub#248 より前）では、画面に `canReactions` が届かないので飛ばす

```bash
git clone https://github.com/4rtofl/Gasho.Hub /tmp/gasho-hub-src && (cd /tmp/gasho-hub-src/go && go build -o ../gasho-hub ./cmd/gasho-hub)
GASHO_E2E_HUB_BIN=/tmp/gasho-hub-src/gasho-hub npm run e2e
```

gasho-hub の機能に頼るテストを、その機能が無い gasho-hub で飛ばすとき：

- gasho-hub 1.27.4 までに入った機能は、版で飛ばしてよい。harness の `goHubFrom("<機能が入った版>")` を使う。ソースからビルドした gasho-hub は、4rtofl/Gasho.Epic#232 から、どのコミットでも 1.27.4 を名乗る（4rtofl/Gasho.Hub の `go/internal/version/version.go`）ので、1.27.4 までの機能は必ず持っていて、版で正しく判定できる
- それより後に入った機能は、版で飛ばさない。ソースからビルドした gasho-hub は、その機能を持っていても 1.27.4 を名乗り、テストが一度も流れなくなる。gasho-hub が画面に送ったもの（最初の snapshot の項目など）があるかを見て、テストの中で `test.skip` する（`e2e/tests/switch-account.spec.ts` の `followSwitch`）。`goHubFrom` に 1.27.4 より新しい版を渡すと、テストを読み込むときにエラーになる

Go 版の gasho-hub との違い：

- 最新版は npm ではなく `latest.json` で調べる。harness が偽の `gasho.4rtofl.org`（`e2e/harness/releases.ts`）を立てて `GASHO_DAEMON_RELEASES`・`GASHO_HUB_RELEASES` に渡し、偽の npm の `npm view` の答えを `latest.json` にして返す（`E404` の失敗は 404、ほかの失敗は 503）。テストは、どちらの版でも、偽の npm に答えを書けばよい
- Gasho サーバーの更新は npm ではなく GitHub Releases の形（4rtofl/Gasho.Hub の `docs/install.md`）。`HubOptions.service` のテストでは、harness（`e2e/harness/hub-service-go.ts`）が次のようにする
  - 4rtofl/Gasho.Hub の 1.2.0 からの形（`docs/install.md`・`scripts/check-update.sh`）に合わせる。gasho-hub は画面を同梱せず、ブラウザーには gasho-web へのリンクの頁を返す。画面は gasho-web が配る
  - `GASHO_E2E_HUB_VERSIONS` の 2 つの版から、リリース（`gasho-hub` だけの tarball と、`"gashoWeb": true` の `manifest.json`）を作り、偽の `gasho.4rtofl.org/hub/`（`GASHO_HUB_RELEASES`）で配る。gasho-web のリリースも偽の `gasho.4rtofl.org/web/` で配る（更新のときに gasho-hub が最新の gasho-web を用意する）
  - install.sh と同じく、gasho-web（リリースの最新の版）を `gasho-web install` でテストの `HOME` に入れて常駐させてから、古い版の tarball を展開した `gasho-hub install` で、テストのフォルダーの中（`GASHO_HUB_HOME`、`HOME`・`XDG_*` もテストのもの）に入れる。gasho-hub のポートはテストごとの空いたポートで、gasho-web の `web.env` の `GASHO_HUB_URL` でそれを教える
  - `systemctl --user` と `loginctl` は PATH の先頭に置いた偽物（`e2e/harness/bin/fake-systemd/`）で、ふだんの systemd には届かない。偽の systemctl は gasho-hub と gasho-web のユニットの状態を、テストに 1 つのフォルダー（`E2E_FAKE_SYSTEMD`。gasho-hub は gasho-web のコマンドを `GASHO_*` を外して流すので、その名前にしない）に分けて持つ。偽の systemctl が受けた start・restart・stop に合わせて、`e2e/harness/bin/service.ts` がユニットの `ExecStart` を systemd と同じように起動し、止まったら起動し直す（ユニットの PATH でも偽の systemctl を先頭に置く）
  - 画面から更新し（`hub.update`）、試用（gasho-web が答え、教える URL がこの gasho-hub に届くのを gasho-hub が確かめる）・確定までを見る。ページは読み込み直さずにつなぎ直す（画面は gasho-web のまま）。試用中の版は `gasho-hub service use` で作り、止まると前の版に自動で戻ることを見る
  - 試す gasho-hub は、4rtofl/Gasho.Hub の main のコミット `0b26329`（Reactions を中継する 4rtofl/Gasho.Hub#248 の入った版。更新の形は 4rtofl/Gasho.Hub#121 から同じ）。その `go/internal/version/version.go` の `var Version` を 1.90.0・1.90.1 に書き換えてビルドする。CI（`e2e-rust.yml`）も既定でこのコミットをビルドする（手で流すときは `hub-ref` で変えられる）
  - macOS では launchd の偽物を用意していないので、Go 版のときはこのテストを飛ばす
- ほかの違いは、TypeScript 版と突き合わせていた頃の 4rtofl/Gasho.Hub の [`tests/parity/differences.md`](https://github.com/4rtofl/Gasho.Hub/blob/4ee3638c21766d855c7459ce960d8a0379e28891/tests/parity/differences.md) にある（parity の試験とともに、今の Gasho.Hub からは消えた）

## ライセンス

[Mozilla Public License 2.0](LICENSE)
