import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { quotaProbe } from "../minimax-probe.ts";

function probe(script: string) {
  const dir = mkdtempSync(join(tmpdir(), "mock-mcode-"));
  try {
    const cli = join(dir, "mcode");
    writeFileSync(cli, "#!/bin/sh\n" + script, { mode: 0o700 });
    return JSON.parse(execFileSync("python3", ["-c", quotaProbe, cli, ""], {
      encoding: "utf8", timeout: 5000,
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const idle = 'echo "state=idle:app=mcode"\nread command\necho "MCode status"\n';

test("MiniMax auth block before idle", () => {
  assert.equal(probe('echo "state=blocked:kind=auth:app=mcode"').status, "unauthenticated");
});

test("MiniMax login prompt overrides temporary quota warning", () => {
  const result = probe(idle + 'echo "Sign in with /login"\necho "Quota: Temporarily unavailable"');
  assert.equal(result.status, "unauthenticated");
});

test("MiniMax outage alone does not require login", () => {
  assert.equal(probe(idle + 'echo "Quota: Temporarily unavailable"').status, "error");
});

test("MiniMax reads both quota windows", () => {
  const result = probe(idle + 'echo "5-hour 82% left"\necho "Weekly 31% left"');
  assert.deepEqual(result.rows, { "5-hour": [82, ""], Weekly: [31, ""] });
});
