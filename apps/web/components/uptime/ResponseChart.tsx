"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { RangeKey, SeriesPoint } from "../../lib/types";
import { formatMs } from "../../lib/format";

const HEIGHT = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 44 };

function niceCeil(value: number) {
  if (value <= 0) return 100;
  const power = 10 ** Math.floor(Math.log10(value));
  const unit = value / power;
  const step = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10;
  return step * power;
}

const clock = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" });
const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const full = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

interface Props {
  series: SeriesPoint[];
  range: RangeKey;
  /** True while a different range is loading: the old line stays, dimmed. */
  stale?: boolean;
}

/**
 * Average response time per bucket as one line. Buckets with failed checks
 * are marked on a strip under the plot; buckets with no successful check leave
 * a gap in the line instead of a made-up value.
 */
export default function ResponseChart({ series, range, stale = false }: Props) {
  const gradient = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const model = useMemo(() => {
    if (!width || series.length === 0) return null;
    const times = series.map((point) => new Date(point.t).getTime());
    const first = times[0] ?? 0;
    const last = times[times.length - 1] ?? first;
    const span = Math.max(1, last - first);
    const peak = Math.max(0, ...series.map((point) => point.avgMs ?? 0));
    const top = niceCeil(peak * 1.1);

    const plotW = width - PAD.left - PAD.right;
    const plotH = HEIGHT - PAD.top - PAD.bottom;
    const x = (time: number) => PAD.left + ((time - first) / span) * plotW;
    const y = (ms: number) => PAD.top + plotH - (ms / top) * plotH;

    // Consecutive buckets with a value form one stretch of line.
    const runs: { x: number; y: number }[][] = [];
    let run: { x: number; y: number }[] = [];
    series.forEach((point, index) => {
      if (point.avgMs === null) {
        if (run.length) runs.push(run);
        run = [];
        return;
      }
      run.push({ x: x(times[index] ?? first), y: y(point.avgMs) });
    });
    if (run.length) runs.push(run);

    const step = series.length > 1 ? plotW / (series.length - 1) : plotW;
    return { times, first, last, top, plotW, plotH, x, y, runs, step };
  }, [series, width]);

  const pointAt = (clientX: number) => {
    if (!model || !box.current) return null;
    const left = box.current.getBoundingClientRect().left;
    const ratio = (clientX - left - PAD.left) / model.plotW;
    return Math.min(series.length - 1, Math.max(0, Math.round(ratio * (series.length - 1))));
  };

  const hovered = active !== null ? series[active] : undefined;
  const hoveredX = model && active !== null ? model.x(model.times[active] ?? model.first) : 0;
  const baseline = PAD.top + (model?.plotH ?? 0);
  const anyFailed = series.some((point) => point.down > 0);

  return (
    <div>
      <div
        ref={box}
        className={`relative touch-pan-y select-none transition-opacity duration-200 ${stale ? "opacity-50" : ""}`}
        style={{ height: HEIGHT }}
        onPointerMove={(event) => setActive(pointAt(event.clientX))}
        onPointerDown={(event) => setActive(pointAt(event.clientX))}
        onPointerLeave={() => setActive(null)}
      >
        {model && (
          <svg width={width} height={HEIGHT} role="img" aria-label="Average response time over the selected range">
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--brand)" stopOpacity="0.16" />
                <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Grid and axis labels stay quiet: the line is the subject. */}
            {[0, 0.5, 1].map((share) => {
              const lineY = PAD.top + model.plotH * (1 - share);
              return (
                <g key={share}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={lineY} y2={lineY} stroke="var(--border)" strokeWidth="1" />
                  <text x={PAD.left - 8} y={lineY + 4} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
                    {formatAxis(model.top * share)}
                  </text>
                </g>
              );
            })}

            {[0, 0.25, 0.5, 0.75, 1].map((share) => {
              const time = model.first + (model.last - model.first) * share;
              return (
                <text
                  key={share}
                  x={PAD.left + model.plotW * share}
                  y={HEIGHT - 6}
                  textAnchor={share === 0 ? "start" : share === 1 ? "end" : "middle"}
                  className="fill-muted-foreground text-[10px]"
                >
                  {(range === "24h" ? clock : date).format(new Date(time))}
                </text>
              );
            })}

            {model.runs.map((points, index) => {
              const line = points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("");
              const firstPoint = points[0];
              const lastPoint = points[points.length - 1];
              if (!firstPoint || !lastPoint) return null;
              if (points.length === 1) {
                return <circle key={index} cx={firstPoint.x} cy={firstPoint.y} r="2" fill="var(--brand)" />;
              }
              return (
                <g key={index}>
                  <path
                    d={`${line}L${lastPoint.x.toFixed(1)},${baseline}L${firstPoint.x.toFixed(1)},${baseline}Z`}
                    fill={`url(#${gradient})`}
                  />
                  <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                </g>
              );
            })}

            {/* Failed checks, on the baseline. */}
            {series.map((point, index) =>
              point.down > 0 ? (
                <rect
                  key={point.t}
                  x={model.x(model.times[index] ?? model.first) - Math.max(1.5, Math.min(4, model.step / 2 - 0.5))}
                  y={baseline - 5}
                  width={Math.max(3, Math.min(8, model.step - 1))}
                  height="5"
                  rx="1.5"
                  fill="var(--state-down)"
                />
              ) : null
            )}

            {hovered && (
              <g>
                <line x1={hoveredX} x2={hoveredX} y1={PAD.top} y2={baseline} stroke="var(--muted-foreground)" strokeWidth="1" strokeDasharray="3 3" />
                {hovered.avgMs !== null && (
                  <circle cx={hoveredX} cy={model.y(hovered.avgMs)} r="4.5" fill="var(--brand)" stroke="var(--surface)" strokeWidth="2" />
                )}
              </g>
            )}
          </svg>
        )}

        {model && hovered && (
          <div
            className="pointer-events-none absolute top-1 z-10 w-44 rounded-lg border border-border bg-surface px-3 py-2 shadow-lg shadow-black/10 dark:shadow-black/40"
            style={{
              // Sits beside the crosshair, on whichever side has room.
              left: hoveredX > width - 200 ? hoveredX - 176 - 10 : hoveredX + 10,
            }}
          >
            <p className="text-xs text-muted-foreground">{full.format(new Date(hovered.t))}</p>
            <p className="mt-0.5 font-mono text-sm font-medium text-foreground">
              {hovered.avgMs === null ? "No response" : formatMs(hovered.avgMs)}
            </p>
            {hovered.minMs !== null && hovered.maxMs !== null && hovered.minMs !== hovered.maxMs && (
              <p className="font-mono text-xs text-muted-foreground">
                {formatMs(hovered.minMs)} to {formatMs(hovered.maxMs)}
              </p>
            )}
            {hovered.down > 0 && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-foreground">
                <span className="size-2 rounded-[2px] bg-down" aria-hidden="true" />
                {hovered.down} of {hovered.up + hovered.down} checks failed
              </p>
            )}
          </div>
        )}

        {width > 0 && series.length === 0 && (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            No checks in this range yet.
          </p>
        )}
      </div>

      {anyFailed && (
        <p className="mt-1 flex items-center gap-1.5 pl-11 text-xs text-muted-foreground">
          <span className="h-[5px] w-2 rounded-[1.5px] bg-down" aria-hidden="true" />
          Failed checks
        </p>
      )}
    </div>
  );
}

const formatAxis = (ms: number) => (ms >= 1000 ? `${+(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`);
