// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { PROTOCOL_RANGE } from "./src/lib/protocol-range.ts";

const hub = process.env.GASHO_HUB_DEV ?? "http://127.0.0.1:7740";

/**
 * The build of the screen: GASHO_WEB_BUILD (the Gasho server's package builds it as hub-<version>), or a new one for
 * each build. It goes into the screen and into build.json beside it, which the Gasho server reads and tells pages: a
 * page of another build is out of date and reloads (lib/server-update.ts). "dev" under the dev server. build.json also
 * holds the protocols of gasho-hub the screen works with (hubProtocol, lib/protocol-range.ts): gasho-web's release
 * writes its min in latest.json, and gasho-web checks it before switching to an installed version.
 */
const build = process.env.GASHO_WEB_BUILD || `local-${randomUUID().slice(0, 8)}`;

/** The JS and CSS that gasho-web may send compressed: each gets <file>.gz and <file>.br beside it (go/internal/files). */
const COMPRESSED = /^assets\/[^/]+\.(js|css)$/;
const gzip = promisify(zlib.gzip);
const brotli = promisify(zlib.brotliCompress);

async function compress(file: string): Promise<void> {
  const data = await fs.readFile(file);
  const { BROTLI_PARAM_QUALITY, BROTLI_MAX_QUALITY, BROTLI_PARAM_MODE, BROTLI_MODE_TEXT, BROTLI_PARAM_SIZE_HINT, Z_BEST_COMPRESSION } = zlib.constants;
  const params = { [BROTLI_PARAM_QUALITY]: BROTLI_MAX_QUALITY, [BROTLI_PARAM_MODE]: BROTLI_MODE_TEXT, [BROTLI_PARAM_SIZE_HINT]: data.length };
  const [gz, br] = await Promise.all([gzip(data, { level: Z_BEST_COMPRESSION }), brotli(data, { params })]);
  await Promise.all([fs.writeFile(`${file}.gz`, gz), fs.writeFile(`${file}.br`, br)]);
}

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "gasho-build",
      apply: "build",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "build.json", source: `${JSON.stringify({ build, hubProtocol: PROTOCOL_RANGE })}\n` });
      },
    },
    {
      name: "gasho-compress",
      apply: "build",
      // From the files as written, so that what is compressed is what gasho-web would send uncompressed.
      async writeBundle(options, bundle) {
        const dir = options.dir;
        if (!dir) throw new Error("gasho-compress: the build has no output folder");
        await Promise.all(Object.keys(bundle).filter((name) => COMPRESSED.test(name)).map((name) => compress(path.join(dir, name))));
      },
    },
  ],
  define: { __GASHO_WEB_BUILD__: JSON.stringify(command === "serve" ? "dev" : build) },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  server: {
    // During development the UI is served by Vite; WebSocket traffic goes to gasho-hub.
    proxy: {
      "/ws": { target: hub, ws: true },
      "/api": { target: hub },
      // The plugins' files (docs/plugins.md).
      "/plugins": { target: hub },
      // The pictures plugins' views show (plugins/tree/images.ts).
      "/plugin-assets": { target: hub },
      // Images and videos Claude sent in a session.
      "/media": { target: hub },
    },
  },
}));
