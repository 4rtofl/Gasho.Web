#!/bin/sh

# SPDX-FileCopyrightText: 2026 4rtofl
#
# SPDX-License-Identifier: MPL-2.0

# Runs the install.sh of a release that pack.ts built (dist/release) as a machine would, from a folder laid out as
# gasho.4rtofl.org/web/ is (<version>/<tarball>, GASHO_WEB_RELEASES=file://…), and checks what it did, as Gasho.Hub's
# scripts/check-install.sh does for gasho-hub. CI runs it (.github/workflows/ci.yml):
#
#   - a tarball whose SHA-256 does not match: install.sh stops, and nothing is installed
#   - the port held by another program (gasho-hub serves the screen on 7740 until it moves to 7742): install.sh puts the
#     release in place and sets the service up, but does not start it; once the port is free, the service starts
#   - the release: versions/<version>/ (gasho-web and web/), `current`, ~/.local/bin/gasho-web, the service's file (which
#     runs current's gasho-web); the service's gasho-web says its version (/web/config.json), says where gasho-hub is
#     (/.well-known/gasho-hub), and serves the screen (its JS gzipped to a request that accepts it)
#   - install.sh again: it is installed already (0), and the service that runs is not restarted; one stopped and disabled
#     is started; `gasho-web service install` restarts it
#   - the commands of README.md that stop gasho-web (「gasho-web の止め方」, those of this system), run as they are there:
#     the port is free, and the service's file and everything installed are gone, but not web.env
#
#   sh scripts/check-install.sh [dist/release]
#
# On Linux the service is run by a stand-in for systemctl (scripts/fake-systemd/), not the user's systemd; on macOS by
# launchd. GASHO_WEB_PORT (7740 by default) is written into web.env. Run it only where no gasho-web is installed: a
# runner, or (on Linux) with HOME and XDG_* pointed at a temporary folder and another GASHO_WEB_PORT.
set -eu

dist=${1:-dist/release}
here=$(cd "$(dirname "$0")" && pwd)
port=${GASHO_WEB_PORT:-7740}
url=http://127.0.0.1:$port
config_dir=${XDG_CONFIG_HOME:-$HOME/.config}/gasho
root=${GASHO_WEB_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/gasho/web}
bin=$HOME/.local/bin/gasho-web
case $(uname -s) in
  Darwin)
    service="$HOME/Library/LaunchAgents/local.gasho.web.plist"
    log="$HOME/Library/Logs/gasho-web.log"
    ;;
  *)
    service="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/gasho-web.service"
    export FAKE_SYSTEMD_DIR=${FAKE_SYSTEMD_DIR:-$(mktemp -d)}
    PATH="$here/fake-systemd:$PATH"
    log="$FAKE_SYSTEMD_DIR/gasho-web.log"
    ;;
esac

fail() {
  printf '✗ %s\n' "$*" >&2
  [ ! -f "$log" ] || tail -n 60 "$log" >&2
  exit 1
}

version=$(sed -n 's/^VERSION="\(.*\)"$/\1/p' "$dist/install.sh")
[ -n "$version" ] || fail "$dist/install.sh has no version"
[ ! -e "$root" ] || fail "$root is there already: run this on a machine without gasho-web"
[ ! -e "$service" ] || fail "$service is there already: run this on a machine without gasho-web"

work=$(mktemp -d)
holder=
cleanup() {
  [ -z "$holder" ] || kill "$holder" 2>/dev/null || true
  if [ "$(uname -s)" != Darwin ]; then systemctl --user stop gasho-web || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/good/$version" "$work/bad/$version"
for f in "$dist"/*.tar.gz; do
  cp "$f" "$work/good/$version/"
  cp "$f" "$work/bad/$version/"
  printf x >>"$work/bad/$version/$(basename "$f")"
done

mkdir -p "$config_dir"
printf 'GASHO_WEB_PORT=%s\n' "$port" >>"$config_dir/web.env"

# Until gasho-web on the port answers as version `want`.
answers() {
  want=$1
  i=0
  until curl -fs "$url/web/config.json" 2>/dev/null | grep -q "\"version\":\"$want\""; do
    i=$((i + 1))
    [ "$i" -lt 60 ] || fail "gasho-web on $url does not answer as $want"
    sleep 1
  done
}

# How many times the service's gasho-web took its port, by its log.
starts() {
  grep -c "gasho-web $version listening on" "$log" || true
}
# Until it did once more than $1 times, and answers.
started_after() {
  i=0
  until [ "$(starts)" -gt "$1" ]; do
    i=$((i + 1))
    [ "$i" -lt 60 ] || fail "the service was not started again"
    sleep 1
  done
  answers "$version"
}

echo "--- a tarball that does not match"
if GASHO_WEB_RELEASES="file://$work/bad" sh <"$dist/install.sh"; then
  fail "install.sh went on with a tarball that does not match"
fi
[ ! -e "$root/versions/$version" ] || fail "install.sh installed $version with a tarball that does not match"
[ ! -e "$bin" ] || fail "install.sh linked ~/.local/bin/gasho-web with a tarball that does not match"

echo "--- the port held by another program"
node -e 'const s = require("node:net").createServer(); s.listen(Number(process.argv[1]), "0.0.0.0", () => console.log("held"));' "$port" >"$work/holder.log" 2>&1 &
holder=$!
i=0
until grep -q held "$work/holder.log"; do
  i=$((i + 1))
  [ "$i" -lt 50 ] || fail "could not hold port $port: $(cat "$work/holder.log")"
  sleep 0.1
done
GASHO_WEB_RELEASES="file://$work/good" sh <"$dist/install.sh" | tee "$work/held.log" || fail "install.sh failed with the port held"
grep -q "is in use" "$work/held.log" || fail "install.sh did not say the port is in use"
[ "$(readlink "$root/current")" = "versions/$version" ] || fail "current links to $(readlink "$root/current"), not versions/$version"
[ -e "$service" ] || fail "$service was not written"
kill "$holder"
wait "$holder" 2>/dev/null || true
holder=
case $(uname -s) in
  Darwin) launchctl bootstrap "gui/$(id -u)" "$service" || fail "launchctl bootstrap failed" ;;
  *) systemctl --user start gasho-web || fail "systemctl --user start gasho-web failed" ;;
esac
answers "$version"
echo "✓ set up while the port was held, and started once it was free"

for f in gasho-web web/index.html web/build.json; do
  [ -e "$root/versions/$version/$f" ] || fail "versions/$version/$f is not there"
done
[ -z "$(find "$root/versions" -mindepth 1 -maxdepth 1 -name '.*')" ] || fail "a hidden folder is left in versions/"
said=$("$bin" version)
[ "$said" = "$version" ] || fail "~/.local/bin/gasho-web version says $said, not $version"
grep -q "$root/current/gasho-web" "$service" || fail "$service does not run $root/current/gasho-web"
grep -q "GASHO_WEB_LAUNCHER" "$service" || fail "$service does not mark the service (GASHO_WEB_LAUNCHER)"
echo "✓ installed gasho-web $version; $service runs $root/current/gasho-web"

echo "--- the service"
curl -fs "$url/" | grep -qi "<html" || fail "the service's gasho-web does not serve the screen"
curl -fs "$url/sessions/abc" | grep -qi "<html" || fail "the service's gasho-web does not serve index.html for a path of the screen"
curl -fs "$url/build.json" >/dev/null || fail "the service's gasho-web does not serve build.json"
curl -fs "$url/.well-known/gasho-hub" | grep -q '"hub":"http://127.0.0.1:7742"' || fail "/.well-known/gasho-hub: $(curl -s "$url/.well-known/gasho-hub")"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$url/api/health")" = 404 ] || fail "/api/health is not 404"
js=$(cd "$root/current/web" && ls assets/*.js | head -n 1)
curl -fs -H "Accept-Encoding: gzip" -D "$work/js.headers" -o "$work/js.gz" "$url/$js" || fail "the service's gasho-web does not serve $js"
grep -qi "^content-encoding: gzip" "$work/js.headers" || fail "$js is not sent gzipped: $(cat "$work/js.headers")"
gzip -dc <"$work/js.gz" | cmp -s - "$root/current/web/$js" || fail "$js sent gzipped is not $js"
echo "✓ the service runs gasho-web $version and serves the screen, its JS gzipped"

echo "--- install.sh again"
before=$(starts)
GASHO_WEB_RELEASES="file://$work/good" sh <"$dist/install.sh" | tee "$work/again.log" || fail "install.sh again failed"
grep -q "installed already" "$work/again.log" || fail "install.sh again did not say it is installed already"
answers "$version"
[ "$(starts)" -eq "$before" ] || fail "install.sh again restarted the service that runs"

echo "--- install.sh again, with the service stopped and disabled"
case $(uname -s) in
  Darwin)
    target="gui/$(id -u)/local.gasho.web"
    # It may end with an error while the service is still ending.
    launchctl bootout "$target" || true
    launchctl disable "$target" || fail "launchctl disable failed"
    i=0
    while launchctl print "$target" >/dev/null 2>&1; do
      i=$((i + 1))
      [ "$i" -lt 100 ] || fail "launchd did not let the service go"
      sleep 0.2
    done
    ;;
  *)
    systemctl --user stop gasho-web || fail "systemctl --user stop gasho-web failed"
    systemctl --user disable gasho-web || fail "systemctl --user disable gasho-web failed"
    ;;
esac
before=$(starts)
GASHO_WEB_RELEASES="file://$work/good" sh <"$dist/install.sh" | tee "$work/stopped.log" || fail "install.sh with the service stopped failed"
grep -q "gasho-web $version was installed already, but did not run; started it" "$work/stopped.log" || fail "install.sh did not say it started the service"
started_after "$before"
echo "✓ install.sh again started the service that was stopped"

echo "--- gasho-web service install, with the service running"
before=$(starts)
"$bin" service install || fail "gasho-web service install failed"
started_after "$before"
echo "✓ gasho-web service install restarted the service"

echo "--- the commands of README.md that stop gasho-web"
case $(uname -s) in
  Darwin) system=Mac ;;
  *) system=Linux ;;
esac
# The first sh block under 「### <system>」 of 「## gasho-web の止め方」.
awk -v heading="### $system" '
  /^## / { here = ($0 == "## gasho-web の止め方") }
  here && $0 == heading { found = 1; next }
  found && $0 == "```sh" { inside = 1; next }
  inside && $0 == "```" { exit }
  inside { print }
' "$here/../README.md" >"$work/stop.sh"
[ -s "$work/stop.sh" ] || fail "README.md has no commands that stop gasho-web on $system"
cp "$service" "$service.bak"
cat "$work/stop.sh"
sh "$work/stop.sh" || fail "the commands of README.md that stop gasho-web failed"
i=0
while node -e 'const s = require("node:net").connect(Number(process.argv[1]), "127.0.0.1"); s.on("connect", () => process.exit(0)); s.on("error", () => process.exit(1));' "$port"; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || fail "port $port is still in use"
  sleep 1
done
if [ "$system" = Mac ]; then
  if launchctl print "gui/$(id -u)/local.gasho.web" >/dev/null 2>&1; then fail "launchd still has the service"; fi
else
  if systemctl --user is-active --quiet gasho-web; then fail "the service still runs"; fi
fi
for f in "$service" "$service.bak" "$root" "$bin"; do
  if [ -e "$f" ] || [ -L "$f" ]; then fail "$f is left"; fi
done
[ -e "$config_dir/web.env" ] || fail "web.env, which the user wrote, is gone"
echo "✓ README.md's commands stopped gasho-web and removed it"
echo "✓ gasho-web $version"
