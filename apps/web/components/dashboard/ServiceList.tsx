"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { useNow, useOverview } from "../../lib/use-data";
import { formatMs, formatPercent, hostOf, timeAgo } from "../../lib/format";
import type { ServiceSummary } from "../../lib/types";
import { StatusDot } from "../uptime/Status";
import UptimeBars from "../uptime/UptimeBars";
import { button } from "../ui/styles";
import ServiceDialog from "./ServiceDialog";
import { ServiceIndex } from "./DashboardIndex";

// One grid for the header, the rows and the placeholders, so the columns
// cannot drift apart and loading does not move anything.
const GRID =
  "grid items-center gap-x-5 gap-y-3 px-4 sm:px-5 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_4.5rem_4.5rem_1rem]";

export default function ServiceList() {
  const { data, error, isLoading, mutate } = useOverview();
  const now = useNow();
  const [adding, setAdding] = useState(false);

  const services = data?.services;
  const down = services?.filter((service) => service.status === "down") ?? [];
  const reporting = services?.filter((service) => service.status !== "pending") ?? [];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Services</h1>
          <p className="mt-1 flex min-h-5 items-center gap-2 text-sm text-muted-foreground">
            {services === undefined ? (
              !error && <span className="h-3.5 w-44 animate-pulse rounded bg-foreground/[0.07]" />
            ) : services.length === 0 ? (
              "Nothing is being monitored yet."
            ) : reporting.length === 0 ? (
              "Waiting for the first checks."
            ) : (
              <>
                <StatusDot state={down.length ? "down" : "up"} pulse />
                <span className="truncate">
                  {down.length === 0
                    ? reporting.length === 1 ? "The service is up" : `All ${reporting.length} services are up`
                    : `${down.length} of ${reporting.length} ${reporting.length === 1 ? "service is" : "services are"} down`}
                  <span className="max-sm:hidden">{data && now ? ` · updated ${timeAgo(data.generatedAt, now)}` : ""}</span>
                </span>
              </>
            )}
          </p>
        </div>
        <button type="button" className={button.primary} onClick={() => setAdding(true)}>
          <Plus />
          Add service
        </button>
      </div>

      <section className="mt-6 overflow-clip rounded-2xl border border-border bg-surface" aria-label="Monitored services">
        <div className={`${GRID} hidden h-10 border-b border-border text-xs text-muted-foreground md:grid`}>
          <span>Service</span>
          <span>Last 90 days</span>
          <span className="text-right">Uptime</span>
          <span className="text-right">Response</span>
          <span />
        </div>

        {services === undefined ? (
          error ? (
            <div className="px-5 py-14 text-center">
              <p className="text-sm text-foreground">{error.message ?? "The services could not be loaded."}</p>
              <button type="button" className={`${button.secondary} mt-4`} onClick={() => mutate()}>
                Try again
              </button>
            </div>
          ) : (
            isLoading && Array.from({ length: 4 }, (_, index) => <RowSkeleton key={index} />)
          )
        ) : services.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <p className="text-base font-medium text-foreground">Add your first service</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              Give Avadhi an address. It is checked every five minutes, and its history builds up here.
            </p>
            <button type="button" className={`${button.primary} mt-5`} onClick={() => setAdding(true)}>
              <Plus />
              Add service
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {services.map((service) => (
              <Row key={service.id} service={service} />
            ))}
          </ul>
        )}
      </section>

      {services && services.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Uptime is the share of checks that passed in the last 30 days. Response is the average of the last 24 hours.
        </p>
      )}

      <ServiceIndex />
      <ServiceDialog open={adding} onClose={() => setAdding(false)} onSaved={() => mutate()} />
    </main>
  );
}

function Row({ service }: { service: ServiceSummary }) {
  return (
    <li>
      <Link
        href={`/dashboard/${service.id}`}
        className={`${GRID} group py-3.5 outline-none transition-colors duration-150 hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.04]`}
      >
        <div className="flex min-w-0 items-start gap-2.5">
          <StatusDot state={service.status} className="mt-[7px]" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground" title={service.name}>
              {service.name}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={service.url}>
              {service.status === "down" ? (
                <span className="text-red-600 dark:text-red-400">Down · {service.lastError || `HTTP ${service.lastStatusCode}`}</span>
              ) : (
                hostOf(service.url)
              )}
            </p>
          </div>
        </div>

        {/* On phones the figures sit beside the name and the bars take a row. */}
        <p className="text-right font-mono text-sm text-foreground md:hidden">
          {service.status === "pending" ? <span className="font-sans text-xs text-muted-foreground">Pending</span> : formatPercent(service.uptime.d30)}
        </p>

        <UptimeBars days={service.days} size="sm" className="col-span-2 md:col-span-1" />

        <p className="hidden text-right font-mono text-sm text-foreground md:block">{formatPercent(service.uptime.d30)}</p>
        <p className="hidden text-right font-mono text-sm text-muted-foreground md:block">{formatMs(service.avgResponseMs)}</p>
        <ChevronRight className="hidden size-4 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5 md:block" />
      </Link>
    </li>
  );
}

function RowSkeleton() {
  return (
    <div className={`${GRID} animate-pulse border-b border-border py-3.5 last:border-b-0`}>
      <div className="flex items-start gap-2.5">
        <span className="mt-[7px] size-2 rounded-full bg-foreground/10" />
        <div>
          <div className="my-[3px] h-3.5 w-28 rounded bg-foreground/10" />
          <div className="my-[2px] h-3 w-36 rounded bg-foreground/[0.07]" />
        </div>
      </div>
      <div className="h-3.5 w-12 justify-self-end rounded bg-foreground/10 md:hidden" />
      <div className="col-span-2 h-6 rounded-[3px] bg-foreground/[0.07] md:col-span-1" />
      <div className="hidden h-3.5 w-12 justify-self-end rounded bg-foreground/10 md:block" />
      <div className="hidden h-3.5 w-12 justify-self-end rounded bg-foreground/[0.07] md:block" />
      <span className="hidden md:block" />
    </div>
  );
}
