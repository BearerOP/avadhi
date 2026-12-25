"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { PhaseTimes, RangeKey, SeriesPoint } from "../../lib/types";
import { formatMs } from "../../lib/format";
import { PHASES } from "../../lib/monitor";
import { Segmented } from "../ui/controls";

const HEIGHT = 232;
const PAD = { top: 12, right: 8, bottom: 38, left: 44 };
const TIP = 208;

type PhaseKey = keyof PhaseTimes;

// Written out, so Tailwind finds the classes and the SVG the variables.
const COLOR: Record<PhaseKey, { fill: string; dot: string }> = {
  dns: { fill: "var(--phase-dns)", dot: "bg-phase-dns" },
  connect: { fill: "var(--phase-connect)", dot: "bg-phase-connect" },
  tls: { fill: "var(--phase-tls)", dot: "bg-phase-tls" },
  wait: { fill: "var(--phase-wait)", dot: "bg-phase-wait" },
  transfer: { fill: "var(--phase-transfer)", dot: "bg-phase-transfer" },
};

const VIEWS = [
  { value: "phases", label: "Phases" },
  { value: "total", label: "Total" },
] as const;
type View = (typeof VIEWS)[number]["value"];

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

const sumOf = (phases: PhaseTimes) => PHASES.reduce((sum, { key }) => sum + phases[key], 0);

interface Spot {
  x: number;
  point: SeriesPoint;
}

interface Props {
  series: SeriesPoint[];
  range: RangeKey;
  /** True while a different range is loading: the old chart stays, dimmed. */
  stale?: boolean;
}

/**
 * How long answers took, per bucket: stacked by the phases of the request, or
 * as one line. Buckets from before phases were recorded show as one plain
 * total. Failed checks are marked on a strip under the plot, and buckets with
 * no successful check leave a gap instead of a made-up value.
 */
export default function ResponseChart({ series, range, stale = false }: Props) {
  const gradient = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [view, setView] = useState<View>("phases");

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The phases this monitor has at all (plain http has no TLS), with their
  // average over the range, every successful check counting the same.
  const phases = useMemo(() => {
    const split = series.filter((point) => point.phases && point.up > 0);
    const checks = split.reduce((sum, point) => sum + point.up, 0);
    return PHASES.map(({ key, label }) => ({
      key,
      label,
      avg: checks ? split.reduce((sum, point) => sum + point.phases![key] * point.up, 0) / checks : 0,
    })).filter(({ key }) => split.some((point) => point.phases![key] > 0));
  }, [series]);
  // One phase is the total: there is nothing to stack.
  const canSplit = phases.length > 1;
  const stacked = canSplit && view === "phases";

  const model = useMemo(() => {
    if (!width || series.length === 0) return null;
    const times = series.map((point) => new Date(point.t).getTime());
    const first = times[0] ?? 0;
    const last = times[times.length - 1] ?? first;
    const plotW = width - PAD.left - PAD.right;
    const plotH = HEIGHT - PAD.top - PAD.bottom;
    const heightOf = (point: SeriesPoint) => (point.avgMs === null ? 0 : stacked && point.phases ? sumOf(point.phases) : point.avgMs);
    const top = niceCeil(Math.max(0, ...series.map(heightOf)) * 1.1);

    // A single bucket stands in the middle.
    const x = (time: number) => PAD.left + (last > first ? (time - first) / (last - first) : 0.5) * plotW;
    const y = (ms: number) => PAD.top + plotH - (ms / top) * plotH;

    // Neighbouring buckets of one kind (split, or only a total) are drawn as
    // one stretch. Where the kind changes, the plain one reaches the other.
    const runs: { split: boolean; spots: Spot[] }[] = [];
    let run: { split: boolean; spots: Spot[] } | null = null;
    // Time without checks, as while paused, is a gap too: more than a few times
    // the usual distance between two buckets.
    const between = times.slice(1).map((time, index) => time - times[index]!);
    const usual = [...between].sort((a, b) => a - b)[Math.floor(between.length / 2)] ?? 0;
    series.forEach((point, index) => {
      if (index > 0 && between[index - 1]! > usual * 4) run = null;
      if (point.avgMs === null) {
        run = null;
        return;
      }
      const split = stacked && point.phases !== null;
      const spot = { x: x(times[index] ?? first), point };
      if (!run || run.split !== split) {
        const before: Spot | undefined = run?.spots[run.spots.length - 1];
        if (run && !run.split) run.spots.push(spot);
        run = { split, spots: before && !split ? [before, spot] : [spot] };
        runs.push(run);
      } else run.spots.push(spot);
    });

    // Few checks lie minutes apart: a label that repeats says nothing.
    const format = range === "24h" ? clock : date;
    const labels = (last === first ? [0.5] : plotW < 420 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1])
      .map((share) => ({ share, text: format.format(new Date(first + (last - first) * share)) }))
      .filter((label, index, all) => index === 0 || label.text !== all[index - 1]!.text);

    const step = series.length > 1 ? plotW / (series.length - 1) : plotW;
    return { times, first, top, plotW, plotH, x, y, runs, labels, step, heightOf };
  }, [series, width, range, stacked]);

  const pointAt = (clientX: number) => {
    if (!model || !box.current) return null;
    const at = clientX - box.current.getBoundingClientRect().left;
    let nearest = 0;
    model.times.forEach((time, index) => {
      if (Math.abs(model.x(time) - at) < Math.abs(model.x(model.times[nearest]!) - at)) nearest = index;
    });
    return nearest;
  };

  const hovered = active !== null ? series[active] : undefined;
  const hoveredX = model && active !== null ? model.x(model.times[active] ?? model.first) : 0;
  const baseline = PAD.top + (model?.plotH ?? 0);
  const anyFailed = series.some((point) => point.down > 0);
  const anyPlain = stacked && series.some((point) => point.avgMs !== null && !point.phases);

  return (
    <div>
      <div
        ref={box}
        className={`relative touch-pan-y select-none rounded-lg outline-none transition-opacity duration-200 focus-visible:ring-2 focus-visible:ring-brand/40 ${stale ? "opacity-50" : ""}`}
        style={{ height: HEIGHT }}
        role="group"
        aria-label="Response time chart. Use the left and right arrow keys to read it."
        tabIndex={series.length > 0 ? 0 : undefined}
        onPointerMove={(event) => setActive(pointAt(event.clientX))}
        onPointerDown={(event) => setActive(pointAt(event.clientX))}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          const end = series.length - 1;
          const next =
            event.key === "ArrowLeft" ? Math.max(0, (active ?? end + 1) - 1)
            : event.key === "ArrowRight" ? Math.min(end, (active ?? -1) + 1)
            : event.key === "Home" ? 0
            : event.key === "End" ? end
            : null;
          if (next === null) return;
          event.preventDefault();
          setActive(next);
        }}
      >
        {model && (
          <svg width={width} height={HEIGHT} aria-hidden="true">
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--brand)" stopOpacity="0.16" />
                <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Grid and axis labels stay quiet: the data is the subject. */}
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

            {model.labels.map(({ share, text }) => (
              <text
                key={share}
                x={PAD.left + model.plotW * share}
                y={HEIGHT - 6}
                textAnchor={share === 0 ? "start" : share === 1 ? "end" : "middle"}
                className="fill-muted-foreground text-[10px] tabular-nums"
              >
                {text}
              </text>
            ))}

            {model.runs.map(({ split, spots }) => {
              const key = `${split}-${spots[0]!.x}`;
              if (split) return <Stack key={key} spots={spots} keys={phases.map((phase) => phase.key)} y={model.y} apart={model.step >= 10} />;
              const points = spots.map((spot) => ({ x: spot.x, y: model.y(model.heightOf(spot.point)) }));
              const ink = stacked ? "var(--muted-foreground)" : "var(--brand)";
              if (points.length === 1) return <circle key={key} cx={points[0]!.x} cy={points[0]!.y} r="3" fill={ink} />;
              const line = pathOf(points);
              return (
                <g key={key}>
                  <path
                    d={`${line}L${points[points.length - 1]!.x.toFixed(1)},${baseline}L${points[0]!.x.toFixed(1)},${baseline}Z`}
                    fill={stacked ? ink : `url(#${gradient})`}
                    fillOpacity={stacked ? 0.12 : 1}
                  />
                  <path d={line} fill="none" stroke={ink} strokeWidth={stacked ? 1.5 : 2} strokeLinejoin="round" strokeLinecap="round" />
                </g>
              );
            })}

            {/* Failed checks, on their own strip under the plot. */}
            {series.map((point, index) =>
              point.down > 0 ? (
                <rect
                  key={point.t}
                  x={model.x(model.times[index] ?? model.first) - Math.max(3, Math.min(8, model.step - 1)) / 2}
                  y={baseline + 5}
                  width={Math.max(3, Math.min(8, model.step - 1))}
                  height="5"
                  rx="1.5"
                  fill="var(--state-down)"
                />
              ) : null
            )}

            {hovered && (
              <g>
                <line x1={hoveredX} x2={hoveredX} y1={PAD.top} y2={baseline} stroke="var(--foreground)" strokeOpacity="0.5" strokeWidth="1" />
                {hovered.avgMs !== null && (
                  <circle
                    cx={hoveredX}
                    cy={model.y(model.heightOf(hovered))}
                    r="4.5"
                    fill={stacked ? "var(--foreground)" : "var(--brand)"}
                    stroke="var(--surface)"
                    strokeWidth="2"
                  />
                )}
              </g>
            )}
          </svg>
        )}

        {model && hovered && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-lg border border-border bg-surface px-3 py-2 shadow-lg shadow-black/10 dark:shadow-black/40"
            style={{
              width: TIP,
              // Beside the crosshair, on whichever side has room, and never outside the chart.
              left: Math.max(0, hoveredX > width - TIP - 20 ? hoveredX - TIP - 10 : hoveredX + 10),
            }}
          >
            <p className="text-xs text-muted-foreground">{full.format(new Date(hovered.t))}</p>
            {canSplit && hovered.phases && hovered.avgMs !== null ? (
              <dl className="mt-1.5 space-y-1 text-xs">
                {/* Top to bottom as they lie in the stack. */}
                {[...phases].reverse().map(({ key, label }) => (
                  <div key={key} className="flex items-center gap-2">
                    <Swatch phase={key} />
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="ml-auto font-mono tabular-nums text-foreground">{formatPhase(hovered.phases![key])}</dd>
                  </div>
                ))}
                <div className="flex items-center gap-2 border-t border-border pt-1">
                  <dt className="font-medium text-foreground">Total</dt>
                  <dd className="ml-auto font-mono font-medium tabular-nums text-foreground">{formatMs(hovered.avgMs)}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-foreground">
                {hovered.avgMs === null ? "No response" : formatMs(hovered.avgMs)}
              </p>
            )}
            {!stacked && hovered.minMs !== null && hovered.maxMs !== null && hovered.minMs !== hovered.maxMs && (
              <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                {formatMs(hovered.minMs)} to {formatMs(hovered.maxMs)}
              </p>
            )}
            {hovered.down > 0 && (
              <p className="mt-1.5 flex items-center gap-2 text-xs text-foreground">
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
        {/* The arrow keys read the same figures out. */}
        <p className="sr-only" aria-live="polite">
          {hovered &&
            `${full.format(new Date(hovered.t))}: ${hovered.avgMs === null ? "no response" : formatMs(hovered.avgMs)}${
              hovered.phases ? `, ${phases.map(({ key, label }) => `${label} ${formatPhase(hovered.phases![key])}`).join(", ")}` : ""
            }${hovered.down ? `, ${hovered.down} failed` : ""}`}
        </p>
      </div>

      {(canSplit || anyFailed) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {canSplit && <Segmented label="Show" value={view} options={VIEWS} onChange={setView} />}
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {stacked &&
              phases.map(({ key, label, avg }) => (
                <li key={key} className="flex items-center gap-1.5">
                  <Swatch phase={key} />
                  {label}
                  <span className="font-mono tabular-nums text-foreground">{formatPhase(avg)}</span>
                </li>
              ))}
            {anyPlain && (
              <li className="flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-muted-foreground/40" aria-hidden="true" />
                Not split
              </li>
            )}
            {anyFailed && (
              <li className="flex items-center gap-1.5">
                <span className="h-[5px] w-2 rounded-[1.5px] bg-down" aria-hidden="true" />
                Failed checks
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One stretch of buckets as layers, the first phase at the bottom. */
function Stack({ spots, keys, y, apart }: { spots: Spot[]; keys: PhaseKey[]; y: (ms: number) => number; apart: boolean }) {
  // Heights at which each layer starts and ends, per bucket.
  const edges = spots.map(({ point }) => {
    let sum = 0;
    return [0, ...keys.map((key) => (sum += point.phases![key]))];
  });
  if (spots.length === 1) {
    // One bucket has no width of its own: a bar stands for it.
    return keys.map((key, layer) => {
      const from = y(edges[0]![layer]!);
      const to = y(edges[0]![layer + 1]!);
      return <rect key={key} x={spots[0]!.x - (apart ? 6 : 1.5)} width={apart ? 12 : 3} y={to} height={Math.max(0, from - to)} fill={COLOR[key].fill} />;
    });
  }
  const side = (layer: number) => spots.map((spot, index) => ({ x: spot.x, y: y(edges[index]![layer]!) }));
  return (
    <>
      {keys.map((key, layer) => (
        <path key={key} d={`${pathOf(side(layer + 1))}${pathOf(side(layer).reverse()).replace("M", "L")}Z`} fill={COLOR[key].fill} />
      ))}
      {/* A line of the page's own colour keeps neighbouring layers apart, where
          the buckets are wide enough for it not to swallow a narrow spike. */}
      {apart && keys.slice(1).map((key, layer) => (
        <path key={key} d={pathOf(side(layer + 1))} fill="none" stroke="var(--surface)" strokeWidth="1" />
      ))}
    </>
  );
}

const pathOf = (points: { x: number; y: number }[]) => points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join("");

const Swatch = ({ phase }: { phase: PhaseKey }) => <span className={`size-2 shrink-0 rounded-[2px] ${COLOR[phase].dot}`} aria-hidden="true" />;

const formatPhase = (ms: number) => (ms > 0 && ms < 1 ? "<1 ms" : formatMs(ms));
const formatAxis = (ms: number) => (ms >= 1000 ? `${+(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`);
