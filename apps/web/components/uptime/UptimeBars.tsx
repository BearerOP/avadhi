"use client";

import { useRef, useState } from "react";
import type { DayBucket } from "../../lib/types";
import {
  DAY_LEVEL_CLASS,
  DAY_LEVEL_LABEL,
  dayLevel,
  dayUptime,
  formatDay,
  formatMs,
  formatPercent,
} from "../../lib/format";

interface Props {
  /** Oldest first. The newest days are kept when there is no room for all. */
  days: DayBucket[];
  size?: "sm" | "md";
  /** Shown between "N days ago" and "Today", like "99.98% uptime". */
  caption?: string;
  className?: string;
}

// How many days fit is decided by the component's own width (a container
// query), not the window's: 30 when narrow, then 60, then all 90.
const visibility = (fromEnd: number) =>
  fromEnd >= 60 ? "hidden @[560px]:block" : fromEnd >= 30 ? "hidden @[330px]:block" : "";

export default function UptimeBars({ days, size = "md", caption, className = "" }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ index: number; x: number } | null>(null);

  const point = (event: React.PointerEvent) => {
    const bar = (event.target as HTMLElement).closest<HTMLElement>("[data-day]");
    const box = track.current;
    if (!bar || !box) return setHover(null);
    const x = bar.offsetLeft + bar.offsetWidth / 2;
    // Keep the tooltip inside the track at both ends.
    const half = Math.min(104, box.offsetWidth / 2);
    setHover({ index: Number(bar.dataset.day), x: Math.min(Math.max(x, half), box.offsetWidth - half) });
  };

  const day = hover ? days[hover.index] : undefined;
  const level = day ? dayLevel(day) : "nodata";

  return (
    <div className={`@container ${className}`}>
      <div
        ref={track}
        className="relative"
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setHover(null)}
      >
        <div className={`flex gap-[2px] ${size === "sm" ? "h-6" : "h-9"}`} role="img" aria-label={summary(days)}>
          {days.map((entry, index) => (
            <span
              key={entry.date}
              data-day={index}
              className={`min-w-0 flex-1 rounded-[2px] transition-opacity duration-100 ${DAY_LEVEL_CLASS[dayLevel(entry)]} ${visibility(
                days.length - 1 - index
              )} ${hover && hover.index !== index ? "opacity-55" : ""}`}
            />
          ))}
        </div>

        {day && hover && (
          <div
            role="status"
            className="pointer-events-none absolute bottom-[calc(100%+8px)] z-20 w-52 -translate-x-1/2 rounded-lg border border-border bg-surface px-3 py-2.5 text-left shadow-lg shadow-black/10 dark:shadow-black/40"
            style={{ left: hover.x }}
          >
            <p className="text-xs text-muted-foreground">{formatDay(day.date, true)}</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-foreground">
              <span className={`size-2 rounded-full ${DAY_LEVEL_CLASS[level]}`} aria-hidden="true" />
              {DAY_LEVEL_LABEL[level]}
            </p>
            {level !== "nodata" && (
              <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 font-mono text-xs text-muted-foreground">
                <dt className="font-sans">Uptime</dt>
                <dd className="text-right text-foreground">{formatPercent(dayUptime(day))}</dd>
                <dt className="font-sans">Failed checks</dt>
                <dd className="text-right text-foreground">
                  {day.down} of {day.up + day.down}
                </dd>
                {day.avgMs !== null && (
                  <>
                    <dt className="font-sans">Response</dt>
                    <dd className="text-right text-foreground">{formatMs(day.avgMs)}</dd>
                  </>
                )}
              </dl>
            )}
          </div>
        )}
      </div>

      {caption !== undefined && (
        <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
          <span className="@[330px]:hidden">30 days ago</span>
          <span className="hidden @[330px]:inline @[560px]:hidden">60 days ago</span>
          <span className="hidden @[560px]:inline">90 days ago</span>
          <span className="h-px flex-1 bg-border" />
          {caption && (
            <>
              <span className="font-mono">{caption}</span>
              <span className="h-px flex-1 bg-border" />
            </>
          )}
          <span>Today</span>
        </div>
      )}
    </div>
  );
}

function summary(days: DayBucket[]) {
  const checked = days.filter((day) => day.up + day.down > 0);
  const bad = checked.filter((day) => day.down > 0).length;
  if (checked.length === 0) return "No checks recorded yet";
  return `Daily history: ${checked.length} days checked, ${bad} with downtime`;
}

export function UptimeBarsSkeleton({ size = "md" }: { size?: "sm" | "md" }) {
  return <div className={`animate-pulse rounded-[3px] bg-foreground/[0.07] ${size === "sm" ? "h-6" : "h-9"}`} />;
}
