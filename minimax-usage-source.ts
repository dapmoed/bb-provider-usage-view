import { quotaProbe } from "./minimax-probe.js";
import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { usageMeasurementSchema, type UsageMeasurement } from "./usage-source-contract.js";

export const minimaxProviderId = "acp-minimax-code";
const exec = promisify(execFile);

// mcode 0.8.4 omits fractional credits from /status. Observe its existing
// summary read in the short-lived probe only. No CLI files or auth are edited.
// An unrecognized bundle (or older Node) leaves the normal PTY probe intact.
const creditObserver = String.raw`
const { registerHooks } = require("node:module");
const { writeFileSync } = require("node:fs");
if (registerHooks) {
  process.on("bb:minimax-credits", value => {
    if (typeof value !== "string" || !/^\d{1,15}(?:\.\d{1,15})?$/.test(value)) return;
    try { writeFileSync(__dirname + "/balance", value, { mode: 0o600 }); } catch {}
  });
  registerHooks({
    load(url, context, next) {
      const loaded = next(url, context);
      if (!url.includes("/@minimax-ai/code/chunks/") || !url.endsWith(".js") ||
          loaded.format !== "module" || !loaded.source) return loaded;
      const source = String(loaded.source);
      if (!source.includes("op_credit_summary")) return loaded;
      // Only observe the summary, never the legacy opcredit_balance fallback.
      const read = /\b\w+\(\w+,void 0,"total_remaining_amount"\)/;
      if (!read.test(source)) return loaded;
      return { ...loaded, source: source.replace(read,
        '((value)=>{process.emit("bb:minimax-credits",value);return value})($&)') };
    }
  });
}
`;

export async function collectMiniMaxUsage(): Promise<UsageMeasurement> {
  const launcher = join(homedir(), ".minimax-code", "bin", "mcode");
  const account = { accountEmail: null, planLabel: null };
  let usage: unknown;
  const python = ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"];
  try {
    await access(launcher);
  } catch {
    return usageMeasurementSchema.parse({
      observedAt: null, usage: { ...account, status: "not_installed" },
    });
  }
  try {
    const executables = await Promise.all(python.map(async (path) =>
      access(path).then(() => path, () => null),
    ));
    const { stdout } = await exec(executables.find((path) => path !== null) ?? "python3", ["-c", quotaProbe, launcher, creditObserver], {
      timeout: 28_000,
      maxBuffer: 4096,
    });
    const data = JSON.parse(stdout) as {
      status: string;
      remainingCredits?: number;
      rows?: Record<string, [number, string]>;
    };
    if (data.status === "ok" && data.rows) {
      const now = Date.now();
      const windows = Object.entries(data.rows).map(([label, [remaining, reset]]) => {
        const kind = label === "5-hour" ? "five-hour" : "weekly";
        const minutes = Array.from(reset.matchAll(/(\d+)([dhm])/g))
          .reduce((sum, match) => sum + Number(match[1]) *
            (match[2] === "d" ? 1440 : match[2] === "h" ? 60 : 1), 0);
        return {
          kind, id: kind, label, usedPercent: 100 - remaining,
          resetsAt: minutes > 0 ? new Date(now + minutes * 60_000).toISOString() : null,
          model: null, cost: null,
        };
      });
      return usageMeasurementSchema.parse({
        observedAt: now,
        usage: {
          ...account, status: "ok", windows,
          ...(data.remainingCredits !== undefined
            ? { remainingCredits: data.remainingCredits }
            : {}),
        },
      });
    }
    if (data.status === "unauthenticated") usage = { ...account, status: "unauthenticated" };
  } catch {
    // Do not surface the terminal output or process environment.
  }
  return usageMeasurementSchema.parse({
    observedAt: null,
    usage: usage ?? { ...account, status: "error", message: "MiniMax Code quota was unavailable." },
  });
}
