import type { UsageWindow } from "./usage-schema.js";

export type UsageDisplayMode = "remaining" | "used";

export function normalizeUsageDisplayMode(value: unknown): UsageDisplayMode {
  return value === "used" ? "used" : "remaining";
}

export function displayUsagePercent(
  usedPercent: number,
  mode: UsageDisplayMode,
): number {
  const used = Math.min(100, Math.max(0, usedPercent));
  return mode === "remaining" ? 100 - used : used;
}

export function usageBarColorClass(usedPercent: number): string {
  if (usedPercent >= 95) return "bg-destructive";
  if (usedPercent >= 80) return "bg-warning";
  return "bg-primary";
}

export function formatUsageReset(resetsAt: string | null): string | null {
  if (resetsAt === null) return null;
  const reset = new Date(resetsAt);
  if (Number.isNaN(reset.getTime())) return null;
  const diffMs = reset.getTime() - Date.now();
  if (diffMs <= 0) return "Resetting now";
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 60) return `Resets in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const remainingMinutes = minutes % 60;
    return remainingMinutes === 0
      ? `Resets in ${hours} hr`
      : `Resets in ${hours} hr ${remainingMinutes} min`;
  }
  const withinWeek = diffMs < 7 * 24 * 60 * 60_000;
  const formatted = reset.toLocaleString(undefined, {
    weekday: withinWeek ? "short" : undefined,
    month: withinWeek ? undefined : "short",
    day: withinWeek ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `Resets ${formatted}`;
}

export function formatUsdCents(
  cents: number,
  alwaysShowCents: boolean,
): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: alwaysShowCents || cents % 100 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatUsageValue(
  window: UsageWindow,
  mode: UsageDisplayMode,
): string {
  if (window.cost === null) {
    return `${Math.round(displayUsagePercent(window.usedPercent, mode))}% ${mode === "remaining" ? "remaining" : "used"}`;
  }

  const limit = Math.max(0, window.cost.limitUsdCents);
  const used = Math.max(0, window.cost.usedUsdCents);
  const value = mode === "remaining" ? Math.max(0, limit - used) : used;
  const state = mode === "remaining" ? "remaining" : "used";
  return `${formatUsdCents(value, true)} ${state} of ${formatUsdCents(limit, false)}`;
}

export function formatCredits(remaining: number): string {
  return remaining.toLocaleString("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
