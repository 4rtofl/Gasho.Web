<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

# Gasho.Web への貢献

> [!IMPORTANT]
> このリポジトリは記録用で、もう変更もリリースもしません（[README](README.md)）。下に書いてあるのは、開発していたときの決まりです。

貢献の決まり（Issue の立て方、ブランチ、PR、レビューとマージ、リリース）は、Gasho のすべてのリポジトリで共通で、[Gasho.Epic の CONTRIBUTING.md](https://github.com/4rtofl/Gasho.Epic/blob/main/CONTRIBUTING.md) にあります。ここには、このリポジトリだけのことを書きます。

## 必須のチェック

main のルールセットは、PR に次のチェックを求めます。すべて通らないと、マージできません。

- `epic-approved`（下）
- `go`
- `install-worker`
- `install.sh (linux-x64)`
- `test`
- `typecheck`（`reuse lint` も流す。下の「著作権とライセンスの表示」）
- `update (linux-x64)`
- `web:build`

`epic-approved` は、CI の job ではなく、Gasho.Epic の bot（Gasho Triage）が PR の head に付けるコミットのステータスです（[4rtofl/Gasho.Epic#894](https://github.com/4rtofl/Gasho.Epic/issues/894)）。承認の要る Epic（Epic の bot が、その Epic の PR に承認を求めるもの）の sub PR は、その Epic の PR が承認されるまで pending のままで、main に入りません。ほかの PR（承認の要らない Epic の sub PR、sub PR でない PR）には、`.github/workflows/sub-pr-auto-merge.yml` が呼ぶ sub PR の bot が、すぐ success を付けます。fork からの PR には付かないので、マージできません（fork からは PR を出さない決まりです）。判定と付け方は、[Gasho.Epic の README の「承認の要る Epic の sub PR」](https://github.com/4rtofl/Gasho.Epic/blob/main/README.md#承認の要る-epic-の-sub-prepic-approved)にあります。

Linux の `install.sh (linux-x64)`・`update (linux-x64)` は、PR（Draft も）でも main への push でも流します。Mac の確かめは、必須のチェックではなく、PR では流しません（次の節）。

必須のチェックや、下の「手元で確かめる」のコマンドを変えたときは、このファイルを同じ PR で直します。[Gasho.Epic の CONTRIBUTING.md](https://github.com/4rtofl/Gasho.Epic/blob/main/CONTRIBUTING.md) の必須のチェックの表も、同じ親の Issue の中で直します（[この決まりを変えるとき](https://github.com/4rtofl/Gasho.Epic/blob/main/CONTRIBUTING.md#この決まりを変えるとき)）。

## Mac の確かめ

macOS のランナーは数が少なく、組織のすべてのリポジトリで取り合うので、Mac の確かめは PR では流さず、main への push のたびに `.github/workflows/macos.yml` が流します（[4rtofl/Gasho.Epic#1549](https://github.com/4rtofl/Gasho.Epic/issues/1549)）。確かめるのは `update (darwin-arm64)` の 1 つの job です。その中で、install.sh の確かめ（`scripts/check-install.sh`）を流し、`scripts/ci-darwin-reset.sh` で gasho-web の無い機械に戻してから、更新の確かめ（`scripts/check-update.sh`）を流します。

- Mac に関わる変更（install.sh、launchd、更新など）をした PR では、マージの前に、ブランチを選んで手で流します：`gh workflow run macos.yml -R 4rtofl/Gasho.Web --ref <ブランチ>`
- main では、動いている run とランナーの空きを待っている run は、次の push が来ても止めません。その次に控えるのは最新のコミットの 1 つだけで、間のコミットの run は取り消されます
- リリースは、出すコミットの Mac の確かめが通っているときだけ公開します。落ちていれば出さず、まだ終わっていなければ次の起動で見直し、結果が無ければリリースの中で同じ確かめを流し、通ってからビルドします（`scripts/macos-check.ts`）。main で落ちたのが変更のせいでないとき（ネットワークなど）は、その run の job を流し直して通せば、次の起動で出ます

## 手元で確かめる

PR を出す前に、次を流します。Node.js 24 以上と、`go/go.mod` の版の Go が要ります。

```sh
# typecheck・test・web:build
npm ci
npm run typecheck
pipx run reuse==6.3.0 lint
npm test
npm run web:build

# go（gofmt -l は何も出さなければ通る）
(cd go && gofmt -l . && go vet ./... && go test ./...)

# install-worker
(cd infra/install && npm test)

# install.sh（手元のマシンの分）
node scripts/native.ts
node scripts/pack.ts
node scripts/check-release.ts
t=$(mktemp -d) && HOME=$t XDG_CONFIG_HOME=$t/.config XDG_DATA_HOME=$t/.local/share GASHO_WEB_PORT=17740 sh scripts/check-install.sh

# update（手元のマシンの分）
mkdir -p dist/releases && cp -R dist/release dist/releases/0.1.0
node scripts/next-release.ts 0.1.1
t=$(mktemp -d) && HOME=$t XDG_CONFIG_HOME=$t/.config XDG_DATA_HOME=$t/.local/share GASHO_WEB_PORT=17740 sh scripts/check-update.sh dist/releases 0.1.0 0.1.1
```

## 著作権とライセンスの表示

全てのファイルに、[REUSE](https://reuse.software/) の形で著作権とライセンスを書きます。CI の `typecheck` が `reuse lint` で確かめ、表示の無いファイルがあると落ちます。

- ファイルを足したら、先頭に表示を入れます: `pipx run reuse==6.3.0 annotate --copyright 4rtofl --year <今年> --license MPL-2.0 <ファイル>`
- コメントを書けないファイル（JSON・画像・lock ファイルなど）と、作ったまま置くファイル（生成物・テストの fixture）は、`REUSE.toml` に書きます
- 第三者が作ったもの（フォント・音・絵・取り込んだ部品のコード）は、元の著作者とライセンスで書き、そのライセンスの本文を `LICENSES/` に置きます（`pipx run reuse==6.3.0 download <SPDX の ID>`）
- `reuse` は libmagic でファイルの文字コードを読みます。macOS では、先に `brew install libmagic` を入れます
