// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// ctx.exec of a daemon part run as `node daemon.js` (host.ts), as gasho-daemon's own exec.ts runs it for its
// plugin-host: no shell and no terminal; gh and git fail rather than wait for input.
import { spawn } from "node:child_process";
import type { ExecOptions, ExecResult } from "./daemon.ts";

const EXEC_TIMEOUT_MS = 30_000;
const EXEC_MAX_BUFFER = 8 * 1024 * 1024;
/** After SIGTERM, a command gets this long before SIGKILL. */
const EXEC_KILL_MS = 5000;

/** Runs a command without a shell or a terminal, in a process group of its own (stopped as a whole). */
export function exec(command: string, args: string[], opts: ExecOptions = {}, signal?: AbortSignal): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    if (typeof command !== "string" || !Array.isArray(args) || !args.every((a) => typeof a === "string")) {
      reject(new Error("exec: give the command and its arguments as strings"));
      return;
    }
    // Aborted already (no "abort" event comes again): not started, as ctx.github sends nothing then.
    if (signal?.aborted) {
      reject(Object.assign(new Error(`Command failed: ${command} ${args.join(" ")} (stopped (took too long or was aborted))`), { killed: true, stdout: "", stderr: "" }));
      return;
    }
    const max = opts.maxBuffer ?? EXEC_MAX_BUFFER;
    const child = spawn(command, args, {
      cwd: opts.cwd,
      env: { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1", ...opts.env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let killed = false;
    let tooMuch = false;
    let killTimer: NodeJS.Timeout | undefined;
    const stop = () => {
      if (killed || child.pid === undefined) return;
      // The command may have ended while what it started keeps its output open (`sh -c "sleep 3 &"`): its group is
      // stopped all the same, as the output is not closed until then.
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        if (child.exitCode !== null) return;
        child.kill("SIGTERM");
      }
      killed = true;
      killTimer = setTimeout(() => {
        try {
          if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
        } catch {
          // gone
        }
      }, EXEC_KILL_MS);
      killTimer.unref();
    };
    const timer = setTimeout(stop, opts.timeoutMs ?? EXEC_TIMEOUT_MS);
    const onAbort = () => stop();
    signal?.addEventListener("abort", onAbort, { once: true });
    const collect = (into: Buffer[]) => (b: Buffer) => {
      size += b.length;
      if (size > max) {
        tooMuch = true;
        stop();
        return;
      }
      into.push(b);
    };
    child.stdout?.on("data", collect(out));
    child.stderr?.on("data", collect(err));
    child.on("error", (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(Object.assign(new Error(`${command}: ${e.message}`), { code: e.code, killed: false, stdout: "", stderr: "" }));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
      const stdout = Buffer.concat(out).toString("utf8");
      const stderr = Buffer.concat(err).toString("utf8");
      // Output over maxBuffer was cut short: a failure, also when nothing of the command was left to stop by then.
      if (code === 0 && !killed && !tooMuch) {
        resolve({ stdout, stderr });
        return;
      }
      const why = tooMuch ? "output too large" : killed ? "stopped (took too long or was aborted)" : `exit code ${code}`;
      reject(Object.assign(new Error(`Command failed: ${command} ${args.join(" ")} (${why})\n${stderr}`), { code: code ?? undefined, killed, stdout, stderr }));
    });
  });
}
