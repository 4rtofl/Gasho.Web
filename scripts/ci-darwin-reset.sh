#!/bin/sh

# SPDX-FileCopyrightText: 2026 4rtofl
#
# SPDX-License-Identifier: MPL-2.0

# Makes a macOS runner a machine without gasho-web again, between the checks of the update (darwin-arm64) job of CI
# (.github/workflows/macos-check.yml), each of which wants one (scripts/check-install.sh, scripts/check-update.sh), as
# Gasho.Hub's scripts/ci-darwin-reset.sh does: the service is stopped and taken out of launchd, and what was installed is
# removed. Everything is in the runner's own home. CI only: it refuses to run anywhere but a GitHub Actions runner on
# macOS, as on a machine of one's own it would take away its gasho-web.
set -eu

[ "${GITHUB_ACTIONS:-}" = true ] || { echo "ci-darwin-reset.sh runs only on a GitHub Actions runner" >&2; exit 2; }
[ "$(uname -s)" = Darwin ] || { echo "ci-darwin-reset.sh is for macOS" >&2; exit 2; }

label=local.gasho.web
launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
launchctl enable "gui/$(id -u)/$label" 2>/dev/null || true

i=0
while launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1 || nc -z 127.0.0.1 7740 2>/dev/null; do
  i=$((i + 1))
  [ "$i" -lt 50 ] || { echo "gasho-web is still running, or port 7740 is still in use, after the service was stopped" >&2; exit 1; }
  sleep 0.2
done

rm -rf "$HOME/.local/share/gasho/web" "$HOME/.config/gasho/web.env" "$HOME/.config/gasho/web.env.bak"
rm -f "$HOME/Library/LaunchAgents/$label.plist" "$HOME/Library/Logs/gasho-web.log" "$HOME/.local/bin/gasho-web"
echo "✓ no gasho-web on this machine"
