"use client";

import { useEffect, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { Area, AreaChart } from "@/components/charts/area-chart";
import { useChartHoverStore, useChartStable, type WritableChartHoverStore } from "@/components/charts/chart-context";
import { Grid } from "@/components/charts/grid";
import { ChartShaderReveal } from "@/components/charts/shader-reveal";
import { ChartTooltip } from "@/components/charts/tooltip";
import { XAxis } from "@/components/charts/x-axis";
import { YAxis } from "@/components/charts/y-axis";
import type { PhaseTimes, PreviousPoint, RangeKey, SeriesPoint } from "../../lib/types";
import { formatMs } from "../../lib/format";
import { PHASES } from "../../lib/monitor";
import { rowsOf, type Row } from "../../lib/response-rows";
import { Segmented } from "../ui/controls";

export const CHART_HEIGHT = 240;
// Room for the longest labels: "800ms" on the left, half of "10:15 PM" on the right.
const MARGIN = { top: 14, right: 28, bottom: 40, left: 54 };
const ROWS = 4;

type PhaseKey = keyof PhaseTimes;

// Written out, so Tailwind finds the classes and the SVG the variables.
const COLOR: Record<PhaseKey, { fill: string; dot: string }> = {
  dns: { fill: "var(--phase-dns)", dot: "bg-phase-dns" },
  connect: { fill: "var(--phase-connect)", dot: "bg-phase-connect" },
  tls: { fill: "var(--phase-tls)", dot: "bg-phase-tls" },
  wait: { fill: "var(--phase-wait)", dot: "bg-phase-wait" },
  transfer: { fill: "var(--phase-transfer)", dot: "bg-phase-transfer" },
};
const NOW = "var(--chart-line-primary)";
const BEFORE = "var(--chart-line-secondary)";

const VIEWS = [
  { value: "total", label: "Total" },
  { value: "phases", label: "Phases" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const PERIOD: Record<RangeKey, { now: string; before: string }> = {
  "24h": { now: "Last 24 hours", before: "24 hours before" },
  "7d": { now: "Last 7 days", before: "7 days before" },
  "30d": { now: "Last 30 days", before: "30 days before" },
  "90d": { now: "Last 90 days", before: "90 days before" },
};

const DAY_MS = 86_400_000;
const clock = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" });
const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const full = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

interface Props {
  series: SeriesPoint[];
  /** The period before, on the same times. An API from before it was added sends none. */
  previous?: PreviousPoint[];
  range: RangeKey;
  /** True while a different range is loading: the old chart stays, dimmed. */
  stale?: boolean;
}

/**
 * How long answers took, per bucket: as a total over the period before, or
 * stacked by the phases of the request. Buckets from before phases were
 * recorded show there as one plain total. Failed checks are marked on a strip
 * under the plot, and buckets with no successful check leave a gap instead of
 * a made-up value.
 *
 * The look is Bklit UI's "Aurora sweep" (components/charts): light rides the
 * edge as the chart reveals, and wakes again around the pointer.
 */
export default function ResponseChart({ series, previous, range, stale = false }: Props) {
  // Light adds up on dark surfaces; on light ones it paints normally.
  const { resolvedTheme } = useTheme();
  const [view, setView] = useState<View>("total");
  // Only the arrow keys set it; the chart follows the pointer by itself.
  // It is a time, not a place in the list: new data moves the places.
  const [activeAt, setActiveAt] = useState<number | null>(null);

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

  const rows = useMemo(() => rowsOf(series, previous ?? []), [series, previous]);
  const compared = !stacked && rows.some((row) => row.previous !== null);
  const anyFailed = series.some((point) => point.down > 0);
  const anyPlain = stacked && rows.some((row) => row.plain !== null);

  // Few checks lie minutes apart, and few days repeat their date.
  const span = rows.length > 0 ? rows[rows.length - 1]!.date.getTime() - rows[0]!.date.getTime() : 0;
  const days = Math.ceil(span / DAY_MS);
  const labels = useMemo(() => rows.map((row) => (days <= 1 ? clock : date).format(row.date)), [rows, days]);

  const active = useMemo(() => nearest(rows, activeAt), [rows, activeAt]);
  const hovered = active !== null ? rows[active] : undefined;

  return (
    <div>
      <div
        className={`relative select-none rounded-lg outline-none transition-opacity duration-200 focus-visible:ring-2 focus-visible:ring-brand/40 [&_g]:touch-pan-y! ${stale ? "opacity-50" : ""}`}
        style={{ height: CHART_HEIGHT }}
        role="group"
        aria-label="Response time chart. Use the left and right arrow keys to read it."
        tabIndex={rows.length > 0 ? 0 : undefined}
        onPointerMove={() => setActiveAt(null)}
        onPointerDown={() => setActiveAt(null)}
        onBlur={() => setActiveAt(null)}
        onKeyDown={(event) => {
          const end = rows.length - 1;
          const next =
            event.key === "ArrowLeft" ? Math.max(0, (active ?? end + 1) - 1)
            : event.key === "ArrowRight" ? Math.min(end, (active ?? -1) + 1)
            : event.key === "Home" ? 0
            : event.key === "End" ? end
            : null;
          if (next === null || end < 0) return;
          event.preventDefault();
          setActiveAt(rows[next]!.date.getTime());
        }}
      >
        {rows.length === 0 ? (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">No checks in this range yet.</p>
        ) : (
          <div aria-hidden="true">
            <AreaChart
              // The two views have different series, so each reveals as its own chart.
              key={stacked ? "phases" : "total"}
              data={rows}
              margin={MARGIN}
              stacked={stacked}
              revealSignature={range}
              style={{ aspectRatio: "auto", height: CHART_HEIGHT, touchAction: "pan-y" }}
            >
              <Grid horizontal numTicksRows={ROWS} />
              {stacked
                ? phases.map(({ key }) => (
                    <Area key={key} dataKey={key} fill={COLOR[key].fill} fillOpacity={0.8} fadeBottom={0} strokeWidth={1.5} showHighlight={false} connectNulls={false} />
                  ))
                : null}
              {anyPlain ? <Area dataKey="plain" fill="var(--muted-foreground)" fillOpacity={0.14} fadeBottom={0} strokeWidth={1.5} showHighlight={false} connectNulls={false} /> : null}
              {compared ? <Area dataKey="previous" fill={BEFORE} stroke={BEFORE} fadeBottom={100} fillOpacity={0.14} connectNulls={false} /> : null}
              {stacked ? null : <Area dataKey="total" fill={NOW} stroke={NOW} fadeBottom={100} fillOpacity={0.22} strokeWidth={2} connectNulls={false} />}
              <LoneBuckets stacked={stacked} phases={phases} />
              <FailedChecks />
              <KeyboardPoint index={active} />
              <YAxis numTicks={ROWS} formatValue={formatAxis} />
              <XAxis numTicks={Math.min(5, Math.max(2, days <= 1 ? 5 : days))} labels={labels} labelClassName="tabular-nums" />
              <ChartTooltip
                showDatePill={false}
                showDots={!stacked}
                dateLabels={labels}
                content={({ point }) => <Reading row={point as unknown as Row} phases={canSplit ? phases : []} coloured={stacked} before={compared ? PERIOD[range].before : null} />}
              />
              <ChartShaderReveal affect={{ grid: true }} blend={resolvedTheme === "dark" ? "plus-lighter" : "normal"} fx={{ coreWhite: 0.35 }} hoverRadius={36} palette="series" />
            </AreaChart>
          </div>
        )}
        {/* The arrow keys read the same figures out. */}
        <p className="sr-only" aria-live="polite">
          {hovered && spoken(hovered, phases, compared ? PERIOD[range].before : null)}
        </p>
      </div>

      {(canSplit || anyFailed || compared) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {canSplit && <Segmented label="Show" value={view} options={VIEWS} onChange={setView} />}
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {compared && (
              <>
                <li className="flex items-center gap-1.5">
                  <Line color={NOW} />
                  {PERIOD[range].now}
                </li>
                <li className="flex items-center gap-1.5">
                  <Line color={BEFORE} />
                  {PERIOD[range].before}
                </li>
              </>
            )}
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

function nearest(rows: Row[], at: number | null) {
  if (at === null || rows.length === 0) return null;
  const away = (i: number) => Math.abs(rows[i]!.date.getTime() - at);
  return rows.reduce((best, _, i) => (away(i) < away(best) ? i : best), 0);
}

/** What the tooltip says about one bucket. */
function Reading({ row, phases, coloured, before }: { row: Row; phases: { key: PhaseKey; label: string }[]; coloured: boolean; before: string | null }) {
  const { point } = row;
  return (
    <div className="w-52 px-3 py-2">
      <p className="text-xs text-muted-foreground">{full.format(row.date)}</p>
      <dl className="mt-1.5 space-y-1 text-xs">
        {/* Top to bottom as they lie in the stack. */}
        {point?.avgMs != null &&
          point.phases &&
          [...phases].reverse().map(({ key, label }) => (
            <div key={key} className="flex items-center gap-2">
              {coloured && <Swatch phase={key} />}
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="ml-auto font-mono tabular-nums text-foreground">{formatPhase(point.phases![key])}</dd>
            </div>
          ))}
        <div className="flex items-center gap-2 border-border not-first:border-t not-first:pt-1">
          {!coloured && <Line color={NOW} />}
          <dt className="font-medium text-foreground">{point ? "Total" : "No checks"}</dt>
          {point && <dd className="ml-auto font-mono font-medium tabular-nums text-foreground">{point.avgMs === null ? "No response" : formatMs(point.avgMs)}</dd>}
        </div>
        {before && row.before !== null && (
          <div className="flex items-center gap-2">
            <Line color={BEFORE} />
            <dt className="text-muted-foreground">{before}</dt>
            <dd className="ml-auto font-mono tabular-nums text-foreground">{formatMs(row.before)}</dd>
          </div>
        )}
      </dl>
      {!coloured && point && point.minMs !== null && point.maxMs !== null && point.minMs !== point.maxMs && (
        <p className="mt-1 text-xs text-muted-foreground">
          Between <span className="font-mono tabular-nums">{formatMs(point.minMs)}</span> and <span className="font-mono tabular-nums">{formatMs(point.maxMs)}</span>
        </p>
      )}
      {point && point.down > 0 && (
        <p className="mt-1.5 flex items-center gap-2 text-xs text-foreground">
          <span className="size-2 rounded-[2px] bg-down" aria-hidden="true" />
          {point.down} of {point.up + point.down} checks failed
        </p>
      )}
    </div>
  );
}

function spoken({ date: at, point, before }: Row, phases: { key: PhaseKey; label: string }[], period: string | null) {
  const parts = [point ? (point.avgMs === null ? "no response" : formatMs(point.avgMs)) : "no checks"];
  if (point?.phases) parts.push(...phases.map(({ key, label }) => `${label} ${formatPhase(point.phases![key])}`));
  if (period && before !== null) parts.push(`${period} ${formatMs(before)}`);
  if (point?.down) parts.push(`${point.down} failed`);
  return `${full.format(at)}: ${parts.join(", ")}`;
}

/**
 * A bucket with none of its kind beside it has no line or area to be part of,
 * like a new monitor's first, or the first one split into phases.
 */
function LoneBuckets({ stacked, phases }: { stacked: boolean; phases: { key: PhaseKey }[] }) {
  const { data, xScale, yScale } = useChartStable();
  const rows = data as unknown as Row[];
  const kind = (row: Row | undefined) => (row?.total == null ? null : stacked && row.plain === null ? "split" : "whole");
  return (
    <g>
      {rows.map((row, i) => {
        const own = kind(row);
        if (own === null || kind(rows[i - 1]) === own || kind(rows[i + 1]) === own) return null;
        const x = xScale(row.date) ?? 0;
        if (!stacked) return <circle key={i} cx={x} cy={yScale(row.total!) ?? 0} r="3" fill={NOW} />;
        const parts = own === "split" ? phases.map(({ key }) => ({ ms: row[key] ?? 0, fill: COLOR[key].fill })) : [{ ms: row.total!, fill: "var(--muted-foreground)" }];
        let sum = 0;
        return parts.map(({ ms, fill }) => {
          const bottom = yScale(sum) ?? 0;
          const top = yScale((sum += ms)) ?? 0;
          return <rect key={`${i}${fill}`} x={x - 1.5} y={top} width="3" height={Math.max(0, bottom - top)} fill={fill} />;
        });
      })}
    </g>
  );
}

/** Failed checks, on their own strip under the plot. */
function FailedChecks() {
  const { data, xScale, innerWidth, innerHeight } = useChartStable();
  const rows = data as unknown as Row[];
  const width = Math.max(3, Math.min(8, innerWidth / Math.max(1, rows.length - 1) - 1));
  return (
    <g>
      {rows.map((row) =>
        row.point && row.point.down > 0 ? (
          <rect key={row.point.t} x={(xScale(row.date) ?? 0) - width / 2} y={innerHeight + 5} width={width} height="5" rx="1.5" fill="var(--state-down)" />
        ) : null
      )}
    </g>
  );
}

/** Puts the chart's crosshair where the arrow keys are. */
function KeyboardPoint({ index }: { index: number | null }) {
  // The chart hands its own store down, only typed as read-only.
  const store = useChartHoverStore() as WritableChartHoverStore | null;
  const { data, lines, xScale, yScale } = useChartStable();
  useEffect(() => {
    const row = index === null ? undefined : data[index];
    if (!store || index === null || !row) return;
    const yPositions: Record<string, number> = {};
    for (const { dataKey, plotKey } of lines) {
      const value = row[plotKey ?? dataKey];
      if (typeof row[dataKey] === "number" && typeof value === "number") yPositions[dataKey] = yScale(value) ?? 0;
    }
    const mine = { point: row, index, x: xScale(row.date as Date) ?? 0, yPositions };
    store.releasePointer?.();
    store.setTooltipData(mine);
    return () => store.setTooltipData((now) => (now === mine ? null : now));
  }, [store, data, lines, xScale, yScale, index]);
  return null;
}

const Swatch = ({ phase }: { phase: PhaseKey }) => <span className={`size-2 shrink-0 rounded-[2px] ${COLOR[phase].dot}`} aria-hidden="true" />;
const Line = ({ color }: { color: string }) => <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />;

const formatPhase = (ms: number) => (ms > 0 && ms < 1 ? "<1 ms" : formatMs(ms));
const formatAxis = (ms: number) => (ms >= 1000 ? `${+(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`);
