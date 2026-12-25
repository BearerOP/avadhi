"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { api } from "../../lib/api";
import type { IncidentPage, IncidentRow } from "../../lib/alerts";
import { formatDateTime, formatDuration } from "../../lib/format";
import { useOrgPath, useOrgSlug } from "../../lib/org";
import { useIncidents, useNow } from "../../lib/use-data";
import Page, { GroupBar } from "../app/Page";
import { StatusDot } from "../uptime/Status";
import { button } from "../ui/styles";

export default function IncidentList() {
  const slug = useOrgSlug();
  const now = useNow();
  const base = `/incident?org=${encodeURIComponent(slug ?? "")}`;
  const { data, error, mutate } = useIncidents(15_000);
  const [older, setOlder] = useState<{ rows: IncidentRow[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // The first page moves on as incidents close, so what is loaded twice is dropped.
  const past = [...new Map([...(data?.past ?? []), ...(older?.rows ?? [])].map((row) => [row.id, row])).values()];
  const outages = data?.open.filter((row) => !row.test) ?? [];
  const more = older ? older.more : data?.more;

  return (
    <Page
      title="Incidents"
      body="full"
      note={
        data && (
          <>
            <StatusDot state={outages.length > 0 ? "down" : "up"} />
            <span className="truncate">{outages.length > 0 ? `${outages.length} open` : "Nothing is down"}</span>
          </>
        )
      }
    >
      {!data ? (
        error ? (
          <div className="py-24 text-center">
            <p className="text-sm">{error.message}</p>
            <button type="button" className={`${button.secondary} mt-4`} onClick={() => mutate()}>
              Try again
            </button>
          </div>
        ) : (
          <div className="animate-pulse" aria-hidden="true">
            <div className="h-10 border-b border-border bg-foreground/[0.03]" />
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="flex h-[3.75rem] items-center border-b border-border px-4 md:px-6">
                <div className="h-3.5 w-48 rounded bg-foreground/[0.07]" />
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          {data.open.length > 0 && <IncidentRows title="Open" rows={data.open} now={now} />}
          {past.length > 0 ? (
            <IncidentRows title="Past" rows={past} now={now} />
          ) : (
            data.open.length === 0 && (
              <div className="grid flex-1 place-items-center px-5 py-24 text-center">
                <div>
                  <p className="text-base font-medium">No incidents yet</p>
                  <p className="mt-1 text-sm text-muted-foreground text-pretty">When a monitor goes down it is listed here.</p>
                </div>
              </div>
            )
          )}
          {more && (
            <button
              type="button"
              className={`${button.ghost} mx-2 mt-3 self-start`}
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
    </Page>
  );
}

export function IncidentRows({ title, rows, now }: { title: string; rows: IncidentRow[]; now: number }) {
  const path = useOrgPath();
  return (
    <section aria-label={title}>
      <GroupBar>
        <h2 className="text-[13px] font-medium">{title}</h2>
        <span className="text-xs tabular-nums text-muted-foreground">{rows.length}</span>
      </GroupBar>
      <ul>
        {rows.map((row) => {
          const until = row.resolvedAt ? new Date(row.resolvedAt).getTime() : now;
          return (
            <li key={row.id}>
              <Link href={path(`/incidents/${row.id}`)} className="flex items-center gap-2.5 border-b border-border px-4 py-2.5 outline-none transition-colors duration-150 hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.04] md:px-6">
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
