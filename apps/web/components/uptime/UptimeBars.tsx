"use client";

import { useEffect, useRef, useState } from "react";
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
const TOOLTIP_W = 208;
// Tall enough for the fullest tooltip (date, state, three figures).
const TOOLTIP_H = 132;

const visibility = (fromEnd: number) =>
  fromEnd >= 60 ? "hidden @[560px]:block" : fromEnd >= 30 ? "hidden @[330px]:block" : "";

export default function UptimeBars({ days, size = "md", caption, className = "" }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ index: number; x: number; y: number; below: boolean } | null>(null);

  // The day is worked out from where the pointer is along the track, not from
  // the element under it. The pointer is over a gap between two bars about a
  // third of the time, and reading the element made the tooltip blink there.
  const point = (event: React.PointerEvent) => {
    const box = track.current;
    if (!box) return;
    const bars = Array.from(box.querySelectorAll<HTMLElement>("[data-day]")).filter((bar) => bar.offsetWidth > 0);
    const first = bars[0];
    if (!first) return;
    const rect = box.getBoundingClientRect();
    const share = (event.clientX - rect.left) / rect.width;
    const bar = bars[Math.min(bars.length - 1, Math.max(0, Math.floor(share * bars.length)))] ?? first;
    const barRect = bar.getBoundingClientRect();

    // The tooltip is fixed to the window, so no card or frame around the bars
    // can cut it off. It sits above the bar, or below when there is no room
    // above (the first row of a widget, say), and stays inside the window.
    const half = Math.min(TOOLTIP_W / 2, window.innerWidth / 2 - 4);
    const x = Math.min(Math.max(barRect.left + barRect.width / 2, half + 4), window.innerWidth - half - 4);
    const below = rect.top < TOOLTIP_H + 12;
    setHover({ index: Number(bar.dataset.day), x, y: below ? rect.bottom + 8 : rect.top - 8, below });
  };

  // The tooltip is placed in window coordinates, so scrolling makes it stale.
  const showing = hover !== null;
  useEffect(() => {
    if (!showing) return;
    const hide = () => setHover(null);
    window.addEventListener("scroll", hide, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", hide, { capture: true });
  }, [showing]);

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
        onPointerCancel={() => setHover(null)}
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
            className={`pointer-events-none fixed z-50 w-52 -translate-x-1/2 rounded-lg border border-border bg-surface px-3 py-2.5 text-left shadow-lg shadow-black/10 dark:shadow-black/40 ${
              hover.below ? "" : "-translate-y-full"
            }`}
            style={{ left: hover.x, top: hover.y }}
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
