// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A stand-in for gasho-hub, the Gasho server, with only what gasho-web asks of it, for the checks of the update
// (scripts/check-update.sh): point GASHO_HUB_URL at what it prints.
//
//   GET /api/me        200 to the browser whose Cookie has gasho_device=<cookie>, else 401 (a registered browser)
//   GET /api/health    {"ok":true,"version":"0.0.0","protocol":<protocol>}, without protocol when it is "none" (a
//                      gasho-hub before protocols, taken as 1)
//
//   node scripts/fake-hub.ts [--port N] [--host H] [--cookie VALUE] [--protocol N|none]
//
// The port is 0 (any) by default and the cookie "good"; the first line it prints is the base URL. It logs each request
// after it.
import http from "node:http";

export interface Options {
  cookie: string;
  protocol: number | undefined;
}

/** What a request is answered with. */
export function answer(o: Options, method: string, url: string, cookie: string | undefined): { status: number; body: unknown } {
  const path = url.split("?")[0];
  if (method !== "GET") return { status: 405, body: { error: "method not allowed" } };
  if (path === "/api/health") return { status: 200, body: { ok: true, version: "0.0.0", ...(o.protocol === undefined ? {} : { protocol: o.protocol }) } };
  if (path === "/api/me") {
    const sent = (cookie ?? "").split(";").map((c) => c.trim());
    return sent.includes(`gasho_device=${o.cookie}`) ? { status: 200, body: { id: "check", current: true } } : { status: 401, body: { error: "unauthorized" } };
  }
  return { status: 404, body: { error: "not found" } };
}

export function serve(o: Options, port: number, host: string): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    const a = answer(o, req.method ?? "GET", req.url ?? "/", req.headers.cookie);
    console.log(`${req.method} ${req.url} ${a.status}`);
    res.writeHead(a.status, { "content-type": "application/json" });
    res.end(`${JSON.stringify(a.body)}\n`);
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args.splice(i, 2)[1] : undefined;
  };
  const port = Number(opt("--port") ?? 0);
  const host = opt("--host") ?? "127.0.0.1";
  const cookie = opt("--cookie") ?? "good";
  const said = opt("--protocol") ?? "1";
  const protocol = said === "none" ? undefined : Number(said);
  if (args.length > 0 || (protocol !== undefined && !Number.isInteger(protocol))) {
    console.error("usage: node scripts/fake-hub.ts [--port N] [--host H] [--cookie VALUE] [--protocol N|none]");
    process.exit(2);
  }
  const server = await serve({ cookie, protocol }, port, host);
  const at = server.address();
  if (at && typeof at === "object") console.log(`http://${host}:${at.port}`);
}
