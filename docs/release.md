<!--
SPDX-FileCopyrightText: 2026 4rtofl

SPDX-License-Identifier: MPL-2.0
-->

# リリース

> [!IMPORTANT]
> このリポジトリは記録用で、もう変更もリリースもしない（[README](../README.md)）。下に書いてあるのは、開発していたときの決まりと手順。

開発と試験の手順は [development.md](development.md) にある。

## gasho-web のリリース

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

## プラグインの SDK の公開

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
