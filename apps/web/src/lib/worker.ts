import "server-only";

// Run the Python worker CLI (services/worker) from the web app. Arguments go straight to
// the process (no shell); secrets and one-time tokens go on stdin, never in argv.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export function workerBin(): string {
  if (process.env.WORKER_BIN) return process.env.WORKER_BIN;
  const venv = path.resolve(process.cwd(), "../../services/worker/.venv");
  const win = path.join(venv, "Scripts", "sunday.exe");
  return existsSync(win) ? win : path.join(venv, "bin", "sunday");
}

export function runWorker(args: string[], stdin = "", timeoutMs = 120_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(workerBin(), args, {
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      windowsHide: true,
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("the worker took too long"));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", () => {
      clearTimeout(timer);
      // JSON commands print one JSON line last; exit codes signal failure inside that JSON.
      if (out.trim()) resolve(out);
      else reject(new Error(err.trim().split("\n").pop() || "the worker printed nothing"));
    });
    child.stdin.end(stdin);
  });
}
