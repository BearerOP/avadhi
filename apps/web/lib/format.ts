import type { DayBucket } from "./types";

export const formatPercent = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "–";
  // 100 and whole numbers read cleaner without decimals; the rest keep two.
  return `${value === 100 ? "100" : value.toFixed(2)}%`;
};

export const formatMs = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "–";
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
};

export function formatDuration(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days} d ${restHours} h` : `${days} d`;
}

export function timeAgo(iso: string | null | undefined, now: number) {
  if (!iso) return "never";
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86_400)} d ago`;
}

const dateTime = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dayOnly = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const dayLong = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
/** A YYYY-MM-DD day bucket, which is a UTC day. */
export const formatDay = (date: string, long = false) =>
  (long ? dayLong : dayOnly).format(new Date(`${date}T00:00:00Z`));

export const hostOf = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.host + (parsed.pathname === "/" ? "" : parsed.pathname);
  } catch {
    return url;
  }
};

/** How a day went. The same rule colours every history bar in the product. */
export type DayLevel = "nodata" | "up" | "minor" | "partial" | "down";

export function dayLevel(day: Pick<DayBucket, "up" | "down">): DayLevel {
  const total = day.up + day.down;
  if (total === 0) return "nodata";
  if (day.down === 0) return "up";
  const share = (day.up / total) * 100;
  if (share >= 99) return "minor";
  if (share >= 95) return "partial";
  return "down";
}

export const DAY_LEVEL_CLASS: Record<DayLevel, string> = {
  nodata: "bg-nodata",
  up: "bg-up",
  minor: "bg-minor",
  partial: "bg-partial",
  down: "bg-down",
};

export const DAY_LEVEL_LABEL: Record<DayLevel, string> = {
  nodata: "No checks",
  up: "No downtime",
  minor: "Brief downtime",
  partial: "Partial outage",
  down: "Major outage",
};

export const dayUptime = (day: Pick<DayBucket, "up" | "down">) =>
  day.up + day.down === 0 ? null : Math.round((day.up / (day.up + day.down)) * 10_000) / 100;
