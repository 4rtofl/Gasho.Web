<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

# gasho-web-install

`https://gasho.4rtofl.org/web/` から gasho-web のリリースを返す Cloudflare Worker（#8、4rtofl/Gasho.Epic#4）。4rtofl/Gasho.Daemon の `infra/install`（`/daemon/` を返す `gasho-daemon-install`）・4rtofl/Gasho.Hub の `infra/install`（`/hub/` を返す `gasho-hub-install`）と同じ形で、リリースの置き場を持つこのリポジトリが、自分の Worker を持つ。ファイルの本体は、このリポジトリの GitHub Releases（tag は `web-v<版>`。`.github/workflows/release.yml`）に置き、この Worker が返す。install.sh（`scripts/install.sh`）・gasho-web の更新と最新版の確認（`go/internal/release`）には、この URL だけを教える（`GASHO_WEB_RELEASES` の既定 `https://gasho.4rtofl.org/web`）。置き場を変えるときは、この Worker（`wrangler.jsonc` の `vars.RELEASES` と `src/install.ts`）だけを直し、出した gasho-web は作り直さない。

| パス | 返すもの |
|---|---|
| `/web/install.sh` | 最新のリリースの `install.sh`（GitHub の `releases/latest/download/install.sh`）。Beta チャネル |
| `/web/latest.json` | 最新のリリースの `manifest.json`。Beta チャネル |
| `/web/stable/install.sh` | `stable.json` の `web` の版のリリースの `install.sh`（そのまま返す）。Stable チャネル |
| `/web/stable/latest.json` | `stable.json` の `web` の版のリリースの `manifest.json`。Stable チャネル |
| `/web/<版>/install.sh`・`/web/<版>/manifest.json` | tag `web-v<版>` のリリースのもの（pre-release も） |
| `/web/<版>/gasho-web-<platform>.tar.gz` | `https://github.com/4rtofl/Gasho.Web/releases/download/web-v<版>/<ファイル>` への 302 |

- `install.sh` と JSON は、Worker が GitHub から取って（GitHub のリダイレクトをたどる）200 で返す。`Content-Type` は `text/plain; charset=utf-8`・`application/json`
- tarball は Worker を通さない。Worker は GitHub に問い合わせずに 302 を返し、GitHub がさらにファイルの置き場（`release-assets.githubusercontent.com`）へ 302 する。取る側（install.sh の curl の `-L`、gasho-web の更新の net/http）は、2 段のリダイレクトをたどる。無い版・無いファイルは、たどった先で GitHub が 404 を返す
- 受け付けるのは、`x.y.z`（`/^\d{1,9}\.\d{1,9}\.\d{1,9}$/`）の版と、上のファイル名（platform は `darwin-arm64`・`linux-x64`）だけ。ほかは 404。メソッドは GET と HEAD だけ（ほかは 405）
- GitHub が 404 を返したものは 404。GitHub の `releases/latest` は pre-release を返さないので、pre-release しか無いあいだ（Actions の変数 `WEB_PRERELEASE=true`）、`/web/install.sh` と `/web/latest.json` は 404 になる。無い版も 404
- GitHub が 404 のほかの失敗を返したとき・つながらないとき・5 秒のうちにファイルを送り終えないときは、GitHub の同じファイルへの 302 を返す（`Cache-Control: no-store`。キャッシュしない）。取る側は、GitHub から直接取る。取れなかった理由はログに出す
- キャッシュ：GitHub から取ったものは、Cloudflare の Cache API に、200 は 5 分、404 は 1 分置く（キーはパス。クエリは見ない）。応答の `Cache-Control` も同じ長さ（`public, max-age=300`・`max-age=60`）。tarball の 302 と、受け付けないパスの 404 は `max-age=300`。そのため、新しいリリースを公開してから `/web/latest.json` などに出るまで、最長 5 分（それまで 404 だったものは 1 分）かかる
- GitHub のトークンも secret も持たない（このリポジトリは公開）

### Stable チャネル（`/web/stable/`）

チャネル（Beta・Stable）は 4rtofl/Gasho.Epic#261 で足した（このリポジトリは #130。決まりと gasho-hub 側は 4rtofl/Gasho.Hub の `docs/release-channel.md`）。今の `/web/install.sh`・`/web/latest.json` は、変えずに Beta として返す。形は 4rtofl/Gasho.Hub の Worker の `/hub/stable/` と同じ。

- Stable の版は、4rtofl/Gasho.Epic の main の `stable.json`（`wrangler.jsonc` の `vars.STABLE`、`https://raw.githubusercontent.com/4rtofl/Gasho.Epic/main/stable.json`）の `web` を読む。トークンは持たない（Gasho.Epic は公開）。形は `{"epic": "<コミット>", "daemon": "x.y.z", "hub": "x.y.z", "web": "x.y.z"}`
- 要求のたびに `stable.json` を読み、その版の `web-v<版>` のリリースのファイルを返す。答えは、ほかと同じくパスをキーに Cache API に置く（200 は 5 分、404 は 1 分）。そのため `stable.json` が書き換わってから `/web/stable/latest.json` が新しい版を返すまで、raw.githubusercontent.com のキャッシュ（5 分ほど）と合わせて、最長 10 分ほどかかる
- `stable.json` が無いときは、`/web/stable/*` は 404（1 分キャッシュ）
- `stable.json` が読めない（404 のほかの失敗・つながらない・5 秒のうちに読み終えない）、JSON でない、`web` に `x.y.z` の版が無いときは 502（キャッシュしない）。ログに理由を出す
- `stable.json` の版のリリースが無いときは 404
- その版のファイルを GitHub から取れないときは、上と同じく、GitHub のその版のファイルへの 302 を返す
- `/web/stable/install.sh` は、リリースの `install.sh` を書き換えずに返す（`/hub/stable/install.sh` と違い、チャネルの行を差し込まない）。gasho-web のチャネルは、入れ方ではなく gasho-hub の `/api/health` の `channel` で決まるため。gasho-hub の Stable の install.sh（`/hub/stable/install.sh`）は、gasho-web をここから入れる
- gasho-web の更新（`/web/update` と自動の更新）は、gasho-hub が Stable と答えるとき `/web/stable/latest.json` を読む（`go/internal/release`）

## デプロイの手順

4rtofl.org の Cloudflare に入れる人が流す。Cloudflare には `npx wrangler login` でログインしておく。

### 1. DNS のレコード

`gasho.4rtofl.org` の DNS のレコード（`AAAA` `gasho` `100::`、Proxied）は、gasho-daemon の Worker（4rtofl/Gasho.Daemon の `infra/install`）のために作ってあるので、作らなくてよい。この Worker は、同じ host の `/web/` の route を足すだけ。

### 2. デプロイする

```sh
cd infra/install
npm install
npx wrangler deploy
```

route（`gasho.4rtofl.org/web/*`、zone `4rtofl.org`）は `wrangler.jsonc` の `routes` に書いてあるので、deploy で付く。`/daemon/*`（`gasho-daemon-install`）・`/hub/*`（`gasho-hub-install`）の route とは重ならないので、そちらは触らない。`workers.dev` には出さない（`workers_dev: false`）。

`npx wrangler tail` を開いておくと、要求と、GitHub が 404 のほかを返したときのログが見られる。

### 3. 確かめる

最初のリリース（`web-v0.1.0`）を公開したあとに流す。リリースがまだ無いあいだは、JSON と install.sh は 404、tarball は 302 の先で GitHub が 404 を返す。

```sh
curl -fsSL https://gasho.4rtofl.org/web/0.1.0/manifest.json
curl -sI https://gasho.4rtofl.org/web/0.1.0/gasho-web-linux-x64.tar.gz   # 302 と Location
curl -fsSL -o x.tar.gz https://gasho.4rtofl.org/web/0.1.0/gasho-web-linux-x64.tar.gz && sha256sum x.tar.gz   # manifest.json の sha256 と同じ
curl -s -o /dev/null -w '%{http_code}\n' https://gasho.4rtofl.org/web/latest.json   # pre-release しか無いあいだは 404
curl -fsSL https://gasho.4rtofl.org/web/stable/latest.json        # stable.json の web の版
curl -fsSL https://gasho.4rtofl.org/web/stable/install.sh | head -3
```

## 手元で動かす

```sh
npm install
npx wrangler dev        # http://localhost:8787/web/0.1.0/manifest.json などで、本物の GitHub から取って返す
```

`wrangler dev` は Cloudflare へのログインが要らない（手元の workerd で動く）。キャッシュは `.wrangler/` に置かれる。

## テスト

```sh
npm test
```

Node.js 24 の組み込みのテストで動かす（`npm install` は要らない）。CI では `.github/workflows/ci.yml` の `install-worker` の job が流す。

`src/index.ts` は Worker の入り口（`export default`）だけにし、中身は `src/install.ts` に置く。Workers は入り口のモジュールの export を全部 handler と見なすので、定数などを export すると起動しない。
