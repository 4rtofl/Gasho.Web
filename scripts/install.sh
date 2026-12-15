#!/bin/sh

# SPDX-FileCopyrightText: 2026 4rtofl
#
# SPDX-License-Identifier: MPL-2.0

# Installs gasho-web, the screen of Gasho, which it serves (port 7740) beside gasho-hub, the Gasho server:
#
#   curl -fsSL https://gasho.4rtofl.org/web/install.sh | sh
#
# It downloads the release of this machine (darwin-arm64, linux-x64) into a temporary folder, checks its SHA-256,
# unpacks it, and runs its `gasho-web install` with the arguments given here, which puts it in
# ~/.local/share/gasho/web/versions/<version>/ and keeps it running as a service (as Gasho.Hub's install.sh does for
# gasho-hub). The release writes its version and the SHA-256 of each tarball below (scripts/pack.ts).
# GASHO_WEB_RELEASES changes where it downloads from (to try a release from elsewhere); the tarball is
# <GASHO_WEB_RELEASES>/<version>/<file>.
#
# Beside what POSIX sh has, it uses curl, tar, uname, mktemp and sha256sum (shasum -a 256 on macOS) only.
set -eu

VERSION="@VERSION@"
SHA256_DARWIN_ARM64="@SHA256_DARWIN_ARM64@"
SHA256_LINUX_X64="@SHA256_LINUX_X64@"
RELEASES="${GASHO_WEB_RELEASES:-https://gasho.4rtofl.org/web}"

say() {
  printf '%s\n' "$*"
}

fail() {
  printf 'gasho-web install.sh: %s\n' "$*" >&2
  exit 1
}

# This machine as a release names it.
platform() {
  os=$(uname -s)
  arch=$(uname -m)
  # A shell under Rosetta on Apple silicon says x86_64.
  if [ "$os" = Darwin ] && [ "$arch" = x86_64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then
    arch=arm64
  fi
  case "$os-$arch" in
    Darwin-arm64 | Darwin-aarch64) echo darwin-arm64 ;;
    Linux-x86_64 | Linux-amd64) echo linux-x64 ;;
    *) fail "gasho-web has no release for this machine ($os $arch); it runs on macOS (Apple silicon) and Linux (x86_64)" ;;
  esac
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d ' ' -f 1
  else
    fail "neither sha256sum nor shasum is installed, so the download cannot be checked"
  fi
}

main() {
  case "$VERSION" in
    @*) fail "this is the template of install.sh; a release writes its version into it (scripts/pack.ts)" ;;
  esac
  p=$(platform)
  case "$p" in
    darwin-arm64) want=$SHA256_DARWIN_ARM64 ;;
    linux-x64) want=$SHA256_LINUX_X64 ;;
  esac
  case "$want" in
    "" | @*) fail "gasho-web $VERSION has no release for $p" ;;
  esac
  for tool in curl tar mktemp; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is not installed"
  done

  file="gasho-web-$p.tar.gz"
  url="${RELEASES%/}/$VERSION/$file"
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/gasho-web.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  say "downloading gasho-web $VERSION for $p from $url"
  curl -fsSL -o "$tmp/$file" "$url" || fail "could not download $url"
  got=$(sha256 "$tmp/$file")
  if [ "$got" != "$want" ]; then
    fail "$file has SHA-256 $got, not $want: it is not the release of gasho-web $VERSION, so nothing was changed"
  fi
  say "checked its SHA-256 ($want)"
  mkdir "$tmp/release"
  tar -xzf "$tmp/$file" -C "$tmp/release" || fail "could not unpack $file"
  [ -x "$tmp/release/gasho-web" ] || fail "$file has no gasho-web"

  # Not from this script's stdin (curl … | sh reads the script from it).
  code=0
  "$tmp/release/gasho-web" install "$@" </dev/null || code=$?
  exit "$code"
}

# All of it is read before any of it runs: a download cut short runs nothing.
main "$@"
