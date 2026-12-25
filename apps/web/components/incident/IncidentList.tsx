"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../lib/api";
import type { IncidentRow } from "../../lib/alerts";
import { formatDateTime, formatDuration } from "../../lib/format";
import { useOrgPath, useOrgSlug } from "../../lib/org";
import { useApi, useNow } from "../../lib/use-data";
import { StatusDot } from "../uptime/Status";
import { button } from "../ui/styles";

export interface IncidentPage {
  open: IncidentRow[];
  past: IncidentRow[];
  more: boolean;
}

export default function IncidentList() {
  const slug = useOrgSlug();
  const now = useNow();
  const base = `/incident?org=${encodeURIComponent(slug ?? "")}`;
  const { data, error, mutate } = useApi<IncidentPage>(slug ? base : null, { refreshInterval: 15_000 });
  const [older, setOlder] = useState<{ rows: IncidentRow[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // The first page moves on as incidents close, so what is loaded twice is dropped.
  const past = [...new Map([...(data?.past ?? []), ...(older?.rows ?? [])].map((row) => [row.id, row])).values()];
  const outages = data?.open.filter((row) => !row.test) ?? [];
  const more = older ? older.more : data?.more;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <h1 className="text-2xl font-semibold tracking-tight">Incidents</h1>
      <p className="mt-1 flex min-h-5 items-center gap-2 text-sm text-muted-foreground">
        {data && (
          <>
            <StatusDot state={outages.length > 0 ? "down" : "up"} />
            {outages.length > 0 ? `${outages.length} open` : "Nothing is down"}
          </>
        )}
      </p>

      {!data ? (
        error ? (
          <div className="py-16 text-center">
            <p className="text-sm">{error.message}</p>
            <button type="button" className={`${button.secondary} mt-4`} onClick={() => mutate()}>
              Try again
            </button>
          </div>
        ) : (
          <div className="mt-8 h-64 animate-pulse rounded-2xl bg-foreground/[0.05]" aria-hidden="true" />
        )
      ) : (
        <>
          {data.open.length > 0 && <IncidentRows title="Open" rows={data.open} now={now} />}
          {past.length > 0 ? (
            <IncidentRows title="Past" rows={past} now={now} />
          ) : (
            data.open.length === 0 && <p className="mt-8 rounded-2xl border border-dashed border-border px-5 py-14 text-center text-sm text-muted-foreground">No incidents yet. When a monitor goes down it is listed here.</p>
          )}
          {more && (
            <button
              type="button"
              className={`${button.ghost} mt-3`}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const next = await api<IncidentPage>(`${base}&before=${encodeURIComponent(past.at(-1)!.startedAt)}`);
                  setOlder((current) => ({ rows: [...(current?.rows ?? []), ...next.past], more: next.more }));
                } catch {
                  toast.error("The older incidents could not be loaded.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Show older
            </button>
          )}
        </>
      )}
    </main>
  );
}

export function IncidentRows({ title, rows, now }: { title: string; rows: IncidentRow[]; now: number }) {
  const path = useOrgPath();
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-sm font-medium text-muted-foreground">{title}</h2>
      <ul className="divide-y divide-border overflow-clip rounded-2xl border border-border bg-surface">
        {rows.map((row) => {
          const until = row.resolvedAt ? new Date(row.resolvedAt).getTime() : now;
          return (
            <li key={row.id}>
              <Link href={path(`/incidents/${row.id}`)} className="group flex items-center gap-3 px-4 py-3 outline-none transition-colors duration-150 hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.05] sm:px-5">
                <StatusDot state={row.resolvedAt || row.test ? "pending" : "down"} pulse={!row.resolvedAt && !row.test} />
                <div className="min-w-0 flex-1">
                  <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
                    <span className="truncate" title={row.monitor.name}>
                      {row.monitor.name}
                    </span>
                    {row.test && <Tag>Test</Tag>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground" title={row.cause}>
                    {row.cause || "It did not answer"}
                    {!row.resolvedAt && row.acknowledgedAt ? ` · ${row.acknowledgedBy ?? "Someone"} is on it` : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right text-xs text-muted-foreground">
                  <p className="font-mono text-sm tabular-nums text-foreground">{until ? formatDuration(until - new Date(row.startedAt).getTime()) : ""}</p>
                  <p className="tabular-nums">{formatDateTime(row.startedAt)}</p>
                </div>
                <ChevronRight className="hidden size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 sm:block" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export const Tag = ({ children }: { children: React.ReactNode }) => (
  <span className="shrink-0 rounded-md bg-foreground/[0.07] px-1.5 py-0.5 text-[11px] font-medium leading-4 text-muted-foreground">{children}</span>
);
