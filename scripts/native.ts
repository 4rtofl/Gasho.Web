// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Builds gasho-web (go/) into native/<platform>-<arch>/ (the platform and the CPU as Node.js names them), where pack.ts
// takes it into the tarball of each machine, as Gasho.Hub's scripts/native.ts builds gasho-hub. Needs go (the version
// in go/go.mod). It is built statically (CGO_ENABLED=0), so any machine can build it for any other.
//
//   node scripts/native.ts                       for this machine
//   node scripts/native.ts <platform>-<arch>     for one of TARGETS (the release builds each on a runner of its own)
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { webVersion } from "./version.ts";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const NATIVE_DIR = path.join(ROOT, "native");
/** The program of a release, in each folder of native/ (and at the top of each tarball, beside web/). */
export const BINARY = "gasho-web";
/** Beside the program: the sourceHash it was built from. */
export const SOURCE_FILE = "source";
/** The machines a release has a tarball for (as Node.js names them), and Go's GOOS and GOARCH for each. */
export const RELEASE_TARGETS: Record<string, [string, string]> = {
  "darwin-arm64": ["darwin", "arm64"],
  "linux-x64": ["linux", "amd64"],
};
/** The machines gasho-web can be built for: those of a release, and the others Go builds for (by hand). */
const TARGETS: Record<string, [string, string]> = {
  ...RELEASE_TARGETS,
  "darwin-x64": ["darwin", "amd64"],
  "linux-arm64": ["linux", "arm64"],
};
/** What the program is built from (files under the folders included). */
const SOURCES = ["go/go.mod", "go/cmd", "go/internal"];

/** A hash of the program's source, so that no program built from another source gets into a release. */
export function sourceHash(root = ROOT): string {
  const h = crypto.createHash("sha256");
  const walk = (rel: string) => {
    const full = path.join(root, rel);
    if (fs.statSync(full).isDirectory()) {
      for (const e of fs.readdirSync(full).sort()) walk(path.posix.join(rel, e));
    } else {
      h.update(`${rel}\0`).update(fs.readFileSync(full)).update("\0");
    }
  };
  for (const s of SOURCES) walk(s);
  return h.digest("hex");
}

/** Builds gasho-web for platform from the source at root into native/<platform>/ of root. */
export function build(platform: string, root = ROOT): void {
  const target = TARGETS[platform];
  if (!target) throw new Error(`gasho-web is not built for ${platform}`);
  const dir = path.join(root, "native", platform);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("go", ["build", "-trimpath", "-ldflags", "-s -w", "-o", path.join(dir, BINARY), "./cmd/gasho-web"], {
    stdio: "inherit",
    cwd: path.join(root, "go"),
    env: { ...process.env, CGO_ENABLED: "0", GOOS: target[0], GOARCH: target[1] },
  });
  fs.chmodSync(path.join(dir, BINARY), 0o755);
  // What it says is the version of its source.
  if (platform === `${process.platform}-${process.arch}`) {
    const said = execFileSync(path.join(dir, BINARY), ["version"], { encoding: "utf8", env: { ...process.env, GASHO_WEB_ENV: "off" } }).trim();
    const want = webVersion(root);
    if (said !== want) throw new Error(`the gasho-web built says ${said}, not ${want}`);
  }
  fs.writeFileSync(path.join(dir, SOURCE_FILE), `${sourceHash(root)}\n`);
  console.log(`built ${path.relative(process.cwd(), path.join(dir, BINARY))}`);
}

if (import.meta.main) {
  const platform = process.argv[2] ?? `${process.platform}-${process.arch}`;
  if (!TARGETS[platform]) {
    console.error(`usage: node scripts/native.ts [${Object.keys(TARGETS).join(" | ")}]`);
    process.exit(2);
  }
  build(platform);
}
