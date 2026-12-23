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

const quotaProbe = String.raw`
import fcntl, json, os, pty, re, select, signal, struct, sys, tempfile, termios, time

with tempfile.TemporaryDirectory(prefix="bb-mcode-usage-") as directory:
    observer = os.path.join(directory, "credits.cjs")
    with open(observer, "w") as script:
        script.write(sys.argv[2])
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(directory)
        os.environ["TERM"] = "xterm-256color"
        os.environ["NODE_OPTIONS"] = os.environ.get("NODE_OPTIONS", "") + ' --require="' + observer + '"'
        os.execv(sys.argv[1], [sys.argv[1]])
    output = b""
    sent = False
    ready_at = None
    result = {"status": "error"}
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 140, 0, 0))
        os.set_blocking(fd, False)
        deadline = time.monotonic() + 24
        while time.monotonic() < deadline:
            if not sent and ready_at is not None and time.monotonic() >= ready_at:
                os.write(fd, b"/status\r")
                sent = True
                output = b""
            if not select.select([fd], [], [], 0.2)[0]:
                continue
            try:
                chunk = os.read(fd, 65536)
            except BlockingIOError:
                continue
            except OSError:
                break
            if not chunk:
                break
            output = (output + chunk)[-262144:]
            if not sent:
                if b"state=blocked:reason=login" in output or b"blocked:app=mcode:reason=login" in output:
                    result = {"status": "unauthenticated"}
                    break
                if ready_at is None and b"state=idle:app=mcode" in output:
                    ready_at = time.monotonic() + 1
                continue
            clean = re.sub(rb"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", b"", output)
            clean = re.sub(rb"\x1b\[[0-?]*[ -/]*[@-~]", b"", clean)
            if b"MCode status" not in clean:
                continue
            if b"Run /login to view plan and quota" in clean:
                result = {"status": "unauthenticated"}
                break
            rows = {}
            for line in clean.decode(errors="replace").splitlines():
                match = re.search(r"\b(5-hour|Weekly)\b[^│\r\n]*?\b(\d{1,3})% left(?: · resets in ([^│\r\n]+))?", line)
                if match and int(match[2]) <= 100:
                    rows[match[1]] = [int(match[2]), (match[3] or "").strip()]
            if rows:
                result = {"status": "ok", "rows": rows}
            if len(rows) == 2 or b"No Token Plan subscription" in clean or b"Temporarily unavailable" in clean:
                break
    finally:
        try:
            os.kill(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        os.close(fd)
    try:
        with open(os.path.join(directory, "balance")) as balance:
            result["remainingCredits"] = float(balance.read(32))
    except (OSError, ValueError):
        pass
    print(json.dumps(result))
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
