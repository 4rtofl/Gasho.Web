// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Builds the files of a release of gasho-web (GitHub Releases of 4rtofl/Gasho.Web) in dist/release, as Gasho.Hub's
// scripts/pack.ts does for gasho-hub:
//
//   gasho-web-<platform>-<arch>.tar.gz   for each machine built in native/<platform>-<arch>/ (native.ts): gasho-web and
//                                        web/ (the screen, apps/web/dist), side by side at the top of the tarball (no
//                                        folder above them). gasho-web serves the web/ beside itself.
//   manifest.json                        the version, the protocol of gasho-hub the screen needs at least
//                                        (hubProtocol: the min of its build.json's hubProtocol, 0 when it says none),
//                                        and the file, SHA-256 and size of each tarball. The update of gasho-web checks
//                                        what it downloads with it, and refuses a version the Gasho server is too old
//                                        for.
//   install.sh                           scripts/install.sh with the version and the SHA-256 of each tarball written
//                                        into it (installScript): it checks what it downloads with them.
//
// The version is the one in the source (version.ts), the one gasho-web says to `version`. With
// GASHO_NATIVE_REQUIRED=1 (the release), the program missing for one of RELEASE_TARGETS fails the build. The screen is
// taken from apps/web/dist (GASHO_WEB_DIR changes it); build it first (npm run web:build).
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { BINARY, NATIVE_DIR, RELEASE_TARGETS, ROOT, SOURCE_FILE, sourceHash } from "./native.ts";
import { webVersion } from "./version.ts";

export const OUT = path.join(ROOT, "dist/release");
export const WEB_DIR = path.resolve(ROOT, process.env.GASHO_WEB_DIR || "apps/web/dist");
export const MANIFEST = "manifest.json";
export const INSTALL_SH = "install.sh";
/** The template of install.sh: "@VERSION@" and "@SHA256_<PLATFORM>@" (DARWIN_ARM64, LINUX_X64) are filled in. */
export const INSTALL_TEMPLATE = path.join(ROOT, "scripts", INSTALL_SH);
/** What a tarball has at its top, and nothing else. */
export const CONTENTS = [BINARY, "web"];

export interface Manifest {
  version: string;
  hubProtocol: number;
  platforms: Record<string, { file: string; sha256: string; size: number }>;
}

export function tarballName(platform: string): string {
  return `gasho-web-${platform}.tar.gz`;
}

export function sha256(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/** The files of the release in OUT, the manifest and install.sh last: what the release puts on GitHub. */
export function releaseFiles(manifest: Manifest): string[] {
  return [...Object.values(manifest.platforms).map((p) => p.file), MANIFEST, INSTALL_SH];
}

/** The placeholder of a platform's SHA-256 in install.sh: darwin-arm64 → @SHA256_DARWIN_ARM64@. */
export function shaPlaceholder(platform: string): string {
  return `@SHA256_${platform.toUpperCase().replace(/-/g, "_")}@`;
}

/** install.sh for the release `manifest` says: the version and each tarball's SHA-256, empty for one not built. */
export function installScript(template: string, manifest: Manifest): string {
  let text = template.replaceAll("@VERSION@", manifest.version);
  for (const platform of Object.keys(RELEASE_TARGETS)) text = text.replaceAll(shaPlaceholder(platform), manifest.platforms[platform]?.sha256 ?? "");
  const left = /@(VERSION|SHA256_[A-Z0-9_]+)@/.exec(text);
  if (left) throw new Error(`${INSTALL_SH}: ${left[0]} is left unfilled (a platform not in RELEASE_TARGETS?)`);
  return text;
}

/** What install.sh says it installs: its version and the SHA-256 of each platform (empty when it has none). */
export function readInstallScript(text: string): { version: string; sha256: Record<string, string> } {
  const value = (name: string) => new RegExp(`^${name}="([^"]*)"$`, "m").exec(text)?.[1];
  const sha256: Record<string, string> = {};
  for (const platform of Object.keys(RELEASE_TARGETS)) sha256[platform] = value(shaPlaceholder(platform).slice(1, -1)) ?? "";
  return { version: value("VERSION") ?? "", sha256 };
}

/** The protocol of gasho-hub the screen whose build.json is `text` needs at least: its hubProtocol's min, 0 for none. */
export function hubProtocolOf(text: string): number {
  const build = JSON.parse(text) as { hubProtocol?: { min?: unknown } };
  const min = build.hubProtocol?.min;
  if (min === undefined) return 0;
  if (typeof min !== "number" || !Number.isInteger(min) || min < 0) throw new Error(`build.json: hubProtocol.min is not a whole number: ${JSON.stringify(min)}`);
  return min;
}

export function readManifest(dir = OUT): Manifest {
  return JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), "utf8")) as Manifest;
}

/** The same bytes from the same files where GNU tar is there (the release and CI): no owner, no time, sorted. */
function tar(out: string, dir: string): void {
  const gnu = /GNU tar/.test(execFileSync("tar", ["--version"], { encoding: "utf8" }));
  const args = gnu ? ["--sort=name", "--owner=0", "--group=0", "--numeric-owner", "--mtime=@0", "--use-compress-program=gzip -n"] : ["-z"];
  execFileSync("tar", [...args, "-cf", out, "-C", dir, ...CONTENTS], { stdio: "inherit" });
}

export interface PackOptions {
  root?: string;
  out?: string;
  web?: string;
  required?: boolean;
}

export function pack(o: PackOptions = {}): Manifest {
  const root = o.root ?? ROOT;
  const out = o.out ?? OUT;
  const web = o.web ?? WEB_DIR;
  const nativeDir = o.root ? path.join(root, "native") : NATIVE_DIR;
  const version = webVersion(root);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const f of ["index.html", "build.json"]) {
    if (!fs.existsSync(path.join(web, f))) throw new Error(`no screen in ${web} (${f}): build it first (npm run web:build)`);
  }

  const source = sourceHash(root);
  const platforms = fs.existsSync(nativeDir) ? fs.readdirSync(nativeDir).filter((p) => fs.existsSync(path.join(nativeDir, p, BINARY))).sort() : [];
  if (platforms.length === 0) throw new Error("no gasho-web built in native/: build it first (node scripts/native.ts)");
  const missing = Object.keys(RELEASE_TARGETS).filter((p) => !platforms.includes(p));
  if ((o.required ?? process.env.GASHO_NATIVE_REQUIRED === "1") && missing.length > 0) throw new Error(`no gasho-web built for ${missing.join(", ")} in native/`);

  const hubProtocol = hubProtocolOf(fs.readFileSync(path.join(web, "build.json"), "utf8"));
  const manifest: Manifest = { version, hubProtocol, platforms: {} };
  const stage = path.join(out, ".stage");
  for (const platform of platforms) {
    const stamp = path.join(nativeDir, platform, SOURCE_FILE);
    const built = fs.existsSync(stamp) ? fs.readFileSync(stamp, "utf8").trim() : undefined;
    if (built !== source) throw new Error(`native/${platform} was built from another source: build it again (node scripts/native.ts)`);
    const dir = path.join(stage, platform);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(nativeDir, platform, BINARY), path.join(dir, BINARY));
    // An artifact of GitHub Actions does not keep the mode.
    fs.chmodSync(path.join(dir, BINARY), 0o755);
    fs.cpSync(web, path.join(dir, "web"), { recursive: true });
    const file = tarballName(platform);
    tar(path.join(out, file), dir);
    manifest.platforms[platform] = { file, sha256: sha256(path.join(out, file)), size: fs.statSync(path.join(out, file)).size };
  }
  fs.rmSync(stage, { recursive: true, force: true });
  fs.writeFileSync(path.join(out, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(out, INSTALL_SH), installScript(fs.readFileSync(INSTALL_TEMPLATE, "utf8"), manifest), { mode: 0o755 });
  for (const [platform, p] of Object.entries(manifest.platforms)) console.log(`${platform}: ${p.file} ${p.size} bytes, sha256 ${p.sha256}`);
  console.log(`built gasho-web ${version} (for gasho-hub of protocol ${hubProtocol} or later) in ${path.relative(process.cwd(), out) || "."} (machines: ${platforms.join(", ")})`);
  return manifest;
}

if (import.meta.main) pack();
