#!/bin/sh

# SPDX-FileCopyrightText: 2026 4rtofl
#
# SPDX-License-Identifier: MPL-2.0

# Checks the update of gasho-web as a machine runs it, as Gasho.Hub's scripts/check-update.sh does for gasho-hub:
# releases of two versions are served by a local HTTP server as gasho.4rtofl.org/web/ serves them
# (scripts/serve-releases.ts, with its two redirects), a stand-in for gasho-hub answers whether the browser is registered
# and its protocol (scripts/fake-hub.ts), the first release is installed with its install.sh, and the screen's
# /web/update is asked as a browser asks it (with gasho-hub's cookie). CI runs it (.github/workflows/ci.yml):
#
#   - /web/update without the cookie of a registered browser: 401
#   - /web/update says the latest release (latest.json)
#   - to a release that needs a newer Gasho server (hubProtocol): refused at once ("Gasho サーバーを先に上げてください。"),
#     nothing downloaded
#   - to a release whose tarball does not match its manifest.json: the update fails, says so, and nothing changes
#   - to the second: switched, restarted and confirmed after its trial; current and update.json say so; the first is
#     offered to go back to (previous)
#   - back to the first, told to fail as it starts (GASHO_WEB_FAIL_ON_START): it goes back to the second by itself,
#     and /web/update says why (rolledBack)
#   - back to the first: switched to without downloading it
#   - the second's install.sh over the first: it takes over on trial, and waits until it is confirmed
#   - `gasho-web service use <first>`: back to the first from a shell, on trial, confirmed
#
#   sh scripts/check-update.sh <releases> <from> <to>
#
# <releases> holds <version>/ with manifest.json, install.sh and the tarballs, as pack.ts builds them in dist/release
# (scripts/next-release.ts builds another version). On Linux the service is run by a stand-in for systemctl
# (scripts/fake-systemd/), on macOS by launchd. GASHO_WEB_PORT (7740 by default) is written into web.env. Run it only
# where no gasho-web is installed (see check-install.sh).
set -eu

[ $# -eq 3 ] || {
  echo "usage: sh scripts/check-update.sh <releases> <from> <to>" >&2
  exit 2
}
releases=$1 from=$2 to=$3
here=$(cd "$(dirname "$0")" && pwd)
port=${GASHO_WEB_PORT:-7740}
url=http://127.0.0.1:$port
config_dir=${XDG_CONFIG_HOME:-$HOME/.config}/gasho
root=${GASHO_WEB_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/gasho/web}
bin=$HOME/.local/bin/gasho-web
cookie="gasho_device=good"
case $(uname -s) in
  Darwin) log="$HOME/Library/Logs/gasho-web.log" ;;
  *)
    export FAKE_SYSTEMD_DIR=${FAKE_SYSTEMD_DIR:-$(mktemp -d)}
    PATH="$here/fake-systemd:$PATH"
    log="$FAKE_SYSTEMD_DIR/gasho-web.log"
    ;;
esac
fail() {
  printf '✗ %s\n' "$*" >&2
  [ ! -f "$log" ] || tail -n 80 "$log" >&2
  exit 1
}
[ ! -e "$root" ] || fail "$root is there already: run this on a machine without gasho-web"

work=$(mktemp -d)
server= hub=
cleanup() {
  [ -z "$server" ] || kill "$server" || true
  [ -z "$hub" ] || kill "$hub" || true
  if [ "$(uname -s)" != Darwin ]; then systemctl --user stop gasho-web || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
cp -R "$releases/$from" "$releases/$to" "$work/"
# 0.98.0: the second release, with a SHA-256 that does not match its tarball. 0.99.0: one that needs protocol 99.
bad=0.98.0 new=0.99.0
mkdir "$work/$bad" "$work/$new"
cp "$releases/$to"/*.tar.gz "$work/$bad/"
sed -e "s/\"version\": \"$to\"/\"version\": \"$bad\"/" -e 's/"sha256": "[0-9a-f]*"/"sha256": "0000000000000000000000000000000000000000000000000000000000000000"/' \
  "$releases/$to/manifest.json" >"$work/$bad/manifest.json"
sed -e "s/\"version\": \"$to\"/\"version\": \"$new\"/" -e 's/"hubProtocol": [0-9]*/"hubProtocol": 99/' \
  "$releases/$to/manifest.json" >"$work/$new/manifest.json"
grep -q '"hubProtocol": 99' "$work/$new/manifest.json" || fail "the manifest of $to has no hubProtocol"

# The first line a server prints: its URL.
started() {
  i=0
  until first=$(head -n 1 "$1") && [ -n "$first" ]; do
    i=$((i + 1))
    [ "$i" -lt 50 ] || fail "$1: did not start: $(cat "$1")"
    sleep 0.1
  done
  echo "$first"
}
node "$here/serve-releases.ts" "$work" --latest "$to" >"$work/server.log" 2>&1 &
server=$!
base=$(started "$work/server.log")
node "$here/fake-hub.ts" --cookie good --protocol 1 >"$work/hub.log" 2>&1 &
hub=$!
hub_url=$(started "$work/hub.log")
echo "releases at $base, gasho-hub at $hub_url"

# The service reads web.env: where the releases and gasho-hub are, its port, and a short trial.
mkdir -p "$config_dir"
printf 'GASHO_WEB_RELEASES=%s\nGASHO_HUB_URL=%s\nGASHO_WEB_PORT=%s\nGASHO_WEB_PROBATION_MS=5000\n' "$base" "$hub_url" "$port" >>"$config_dir/web.env"

info() {
  curl -fsS -H "Cookie: $cookie" "$url/web/update"
}
update() {
  curl -fsS -H "Cookie: $cookie" -H "Content-Type: application/json" -H "Origin: $url" -d "{\"version\":\"$1\"}" "$url/web/update"
}
# Until gasho-web on the port answers as version $1, for $2 seconds.
answers() {
  i=0
  until curl -fs "$url/web/config.json" 2>/dev/null | grep -q "\"version\":\"$1\""; do
    i=$((i + 1))
    [ "$i" -lt "$2" ] || return 1
    sleep 1
  done
}
# Until $root/$1 is not there.
gone() {
  i=0
  until [ ! -e "$root/$1" ]; do
    i=$((i + 1))
    [ "$i" -lt 60 ] || fail "$1 is still there: $(cat "$root/$1")"
    sleep 1
  done
}
downloads() {
  grep -c "GET /assets/" "$work/server.log" || true
}

echo "--- install $from"
GASHO_WEB_RELEASES=$base sh <"$work/$from/install.sh" || fail "install.sh $from failed"
[ "$("$bin" version)" = "$from" ] || fail "gasho-web version is not $from"
answers "$from" 60 || fail "the service does not run $from"

echo "--- who may ask"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$url/web/update")" = 401 ] || fail "/web/update answered a browser without a cookie"
[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'Cookie: gasho_device=bad' -H 'Content-Type: application/json' -d "{\"version\":\"$to\"}" "$url/web/update")" = 401 ] ||
  fail "/web/update took an update from a browser gasho-hub does not know"
info | grep -q '"canUpdate":true' || fail "the service cannot update: $(info)"
info | grep -q "\"latest\":{\"hubProtocol\":[0-9]*,\"version\":\"$to\"}" || fail "/web/update does not say the latest is $to: $(info)"
info | grep -q '"hubProtocol":1' || fail "/web/update does not say gasho-hub's protocol: $(info)"
echo "✓ $(info)"

echo "--- a release that needs a newer Gasho server"
asked=$(downloads)
said=$(update "$new")
echo "$said" | grep -q '"ok":false' && echo "$said" | grep -q 'Gasho サーバーを先に上げてください。' || fail "the update to $new was not refused: $said"
[ "$(downloads)" -eq "$asked" ] || fail "$new was downloaded"

echo "--- a release that does not match"
update "$bad" | grep -q '"ok":true' || fail "the update to $bad was refused"
i=0
until info | grep -q "\"failed\":{[^}]*\"version\":\"$bad\""; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || fail "the update to $bad did not fail: $(info)"
  sleep 1
done
info | grep -q "SHA-256" || fail "the failure does not say the SHA-256 does not match: $(info)"
[ "$(readlink "$root/current")" = "versions/$from" ] || fail "current changed with a release that does not match"
[ ! -e "$root/versions/$bad" ] || fail "versions/$bad is there"
[ -z "$(find "$root/versions" -mindepth 1 -maxdepth 1 -name '.*')" ] || fail "something is left hidden in versions/"

echo "--- update to $to"
update "$to" | grep -q '"ok":true' || fail "the update to $to was refused"
answers "$to" 120 || fail "the service did not become $to"
[ "$(readlink "$root/current")" = "versions/$to" ] || fail "current links to $(readlink "$root/current"), not versions/$to"
gone trial.json
grep -q "\"to\": \"$to\"" "$root/update.json" || fail "update.json does not say $to: $(cat "$root/update.json")"
[ "$("$bin" version)" = "$to" ] || fail "~/.local/bin/gasho-web version is not $to"
grep -q "GET /assets/$to/" "$work/server.log" || fail "the tarball of $to was not downloaded through the redirects"
info | grep -q "\"previous\":\"$from\"" || fail "/web/update does not offer $from to go back to: $(info)"
echo "✓ updated to $to: $(cat "$root/update.json")"

echo "--- back to $from, told to fail as it starts"
printf 'GASHO_WEB_FAIL_ON_START=%s\n' "$from" >>"$config_dir/web.env"
update "$from" | grep -q '"ok":true' || fail "the update to $from was refused"
i=0
until [ -e "$root/rollback.json" ]; do
  i=$((i + 1))
  [ "$i" -lt 120 ] || fail "$from did not go back to $to"
  sleep 1
done
answers "$to" 60 || fail "the service did not go back to $to"
[ "$(readlink "$root/current")" = "versions/$to" ] || fail "current links to $(readlink "$root/current"), not versions/$to"
info | grep -q "\"rolledBack\":{[^}]*GASHO_WEB_FAIL_ON_START" || fail "/web/update does not say it went back, and why: $(info)"
echo "✓ $from went back to $to: $(cat "$root/rollback.json")"
sed -i.bak '/GASHO_WEB_FAIL_ON_START/d' "$config_dir/web.env"

echo "--- back to $from"
asked=$(downloads)
update "$from" | grep -q '"ok":true' || fail "the update to $from was refused"
answers "$from" 120 || fail "the service did not become $from"
gone trial.json
[ "$(readlink "$root/current")" = "versions/$from" ] || fail "current links to $(readlink "$root/current"), not versions/$from"
[ "$(downloads)" -eq "$asked" ] || fail "$from was downloaded again"
echo "✓ back to $from without downloading it"

echo "--- install.sh $to over $from"
GASHO_WEB_RELEASES=$base sh <"$work/$to/install.sh" | tee "$work/takeover.log" || fail "install.sh $to over $from failed"
grep -q "runs and is confirmed" "$work/takeover.log" || fail "install.sh did not wait until $to was confirmed"
answers "$to" 10 || fail "the service does not run $to"
grep -q "\"from\": \"$from\"" "$root/update.json" || fail "update.json does not say it came from $from: $(cat "$root/update.json")"

echo "--- gasho-web service use $from"
"$bin" service use "$from" || fail "service use $from failed"
answers "$from" 120 || fail "the service did not become $from"
gone trial.json
[ "$(readlink "$root/current")" = "versions/$from" ] || fail "current links to $(readlink "$root/current"), not versions/$from"
echo "✓ gasho-web $from updated itself to $to, went back from a version that failed, back to $from, took $to over by install.sh, and went back with service use"
