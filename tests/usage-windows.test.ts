import assert from "node:assert/strict";
import { test } from "node:test";

import {
  displayUsagePercent,
  formatUsageReset,
  formatUsageValue,
  usageBarColorClass,
} from "../usage-format.ts";
import { normalizeUsageMeasurement } from "../usage-normalization.ts";
import type { UsageMeasurement } from "../usage-source-contract.ts";

const weeklyWindow = {
  id: "weekly",
  kind: "weekly",
  label: "Provider weekly label",
  model: "deepSeek",
  usedPercent: 82,
  resetsAt: "2030-01-02T00:00:00.000Z",
  cost: null,
} as const;

test("missing quota windows do not turn into zero-percent usage", () => {
  const snapshot = {
    accountKey: null,
    observedAt: null,
    usage: { status: "ok", accountEmail: null, plan: null, planLabel: null, windows: [] },
  } satisfies UsageMeasurement;
  assert.deepEqual(normalizeUsageMeasurement(snapshot), snapshot);
});

test("reported windows keep their values and distinguish model and custom labels", () => {
  const customWindow = {
    ...weeklyWindow,
    id: "monthly",
    kind: "custom",
    label: "Monthly limit",
    model: null,
    resetsAt: null,
  } as const;
  const snapshot = {
    accountKey: null,
    observedAt: 123,
    usage: {
      status: "ok",
      accountEmail: null,
      plan: { id: "go", multiplier: null },
      planLabel: null,
      windows: [weeklyWindow, customWindow],
    },
  } satisfies UsageMeasurement;
  const normalized = normalizeUsageMeasurement(snapshot);
  assert.equal(normalized.usage.status, "ok");
  assert.equal(normalized.usage.planLabel, "Go");
  assert.deepEqual(normalized.usage.windows, [
    { ...weeklyWindow, label: "Weekly · DeepSeek" },
    customWindow,
  ]);
  assert.equal(snapshot.usage.windows[0]?.label, "Provider weekly label");
});

test("expired authentication remains distinct from an empty successful result", () => {
  const snapshot = {
    accountKey: null,
    observedAt: null,
    usage: { status: "expired", accountEmail: null, plan: null, planLabel: null },
  } satisfies UsageMeasurement;
  assert.deepEqual(normalizeUsageMeasurement(snapshot), snapshot);
});

test("used and remaining modes clamp bars without muting high-usage warnings", () => {
  for (const [percent, used, remaining] of [
    [-1, 0, 100], [0, 0, 100], [82, 82, 18], [100, 100, 0], [125, 100, 0],
  ] as const) {
    assert.equal(displayUsagePercent(percent, "used"), used);
    assert.equal(displayUsagePercent(percent, "remaining"), remaining);
  }
  assert.equal(formatUsageValue(weeklyWindow, "remaining"), "18% remaining");
  assert.equal(formatUsageValue(weeklyWindow, "used"), "82% used");
  assert.equal(usageBarColorClass(79), "bg-primary");
  assert.equal(usageBarColorClass(80), "bg-warning");
  assert.equal(usageBarColorClass(95), "bg-destructive");
});

test("remaining cost is zero rather than negative after overage", () => {
  const window = { ...weeklyWindow, cost: { usedUsdCents: 500, limitUsdCents: 400 } };
  const expectedZero = new Intl.NumberFormat(undefined, {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(0);
  assert.ok(formatUsageValue(window, "remaining").startsWith(expectedZero + " remaining of "));
});

test("reset labels distinguish missing, stale and upcoming times", (t) => {
  t.mock.method(Date, "now", () => Date.parse("2030-01-01T10:00:00.000Z"));
  assert.equal(formatUsageReset(null), null);
  assert.equal(formatUsageReset("invalid"), null);
  assert.equal(formatUsageReset("2030-01-01T09:59:00Z"), "Resetting now");
  assert.equal(formatUsageReset("2030-01-01T10:27:00Z"), "Resets in 27 min");
  assert.equal(formatUsageReset("2030-01-01T11:30:00Z"), "Resets in 1 hr 30 min");
});

test("unknown provider plan IDs preserve the reported label, including object property names", () => {
  for (const id of ["future-plan", "constructor", "toString", "__proto__"]) {
    const snapshot = {
      accountKey: null,
      observedAt: 123,
      usage: {
        status: "ok",
        accountEmail: null,
        plan: { id, multiplier: null },
        planLabel: "Provider plan",
        windows: [weeklyWindow],
      },
    } satisfies UsageMeasurement;
    assert.equal(normalizeUsageMeasurement(snapshot).usage.planLabel, "Provider plan", id);
  }
});
