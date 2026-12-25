import type { PublicIncident, PublicStatusPage } from "../../lib/types";
import { formatDuration, formatPercent } from "../../lib/format";
import { OVERALL, StatusDot, StatusLabel } from "../uptime/Status";
import UptimeBars from "../uptime/UptimeBars";

const BANNER: Record<PublicStatusPage["overall"], string> = {
  operational: "bg-teal-600 text-white dark:bg-teal-500 dark:text-teal-950",
  partial: "bg-orange-500 text-white dark:text-orange-950",
  major: "bg-red-600 text-white",
  pending: "bg-foreground/[0.06] text-foreground",
  paused: "bg-foreground/[0.06] text-foreground",
};

export function OverallBanner({ page }: { page: PublicStatusPage }) {
  const overall = OVERALL[page.overall];
  return (
    <p className={`rounded-xl px-5 py-4 text-base font-semibold ${BANNER[page.overall]}`}>{overall.title}</p>
  );
}

/** The services of a status page, each with its daily history. */
export function ServiceRows({ page, compact = false }: { page: PublicStatusPage; compact?: boolean }) {
  if (page.services.length === 0) {
    return <p className="px-5 py-8 text-center text-sm text-muted-foreground">No services are listed on this page yet.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {page.services.map((service, index) => (
        <li key={`${service.name}-${index}`} className={compact ? "px-4 py-3.5" : "px-5 py-5"}>
          {/* Services of one project sit together under its name, said once. */}
          {service.group && service.group !== page.services[index - 1]?.group && (
            <p className={`font-semibold text-foreground ${compact ? "mb-3 text-xs" : "mb-4 text-sm"}`}>{service.group}</p>
          )}
          <div className="mb-2.5 flex items-center justify-between gap-4">
            <p className="min-w-0 truncate text-sm font-medium text-foreground" title={service.name}>
              {service.name}
            </p>
            <StatusLabel state={service.status} className={compact ? "text-xs" : ""} />
          </div>
          <UptimeBars
            days={service.days}
            size={compact ? "sm" : "md"}
            className={service.status === "paused" ? "opacity-50" : ""}
            caption={service.uptime90 === null ? "" : `${formatPercent(service.uptime90)} uptime`}
          />
        </li>
      ))}
    </ul>
  );
}

const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const clock = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const dayKey = (iso: string) => iso.slice(0, 10);

/** The last seven days, each with its outages or a line saying there were none. */
export function PastIncidents({ page }: { page: PublicStatusPage }) {
  const now = new Date(page.generatedAt).getTime();
  const days = Array.from({ length: 7 }, (_, back) => new Date(now - back * 86_400_000).toISOString().slice(0, 10));
  const byDay = new Map<string, PublicIncident[]>();
  for (const incident of page.incidents) {
    const key = dayKey(incident.startedAt);
    byDay.set(key, [...(byDay.get(key) ?? []), incident]);
  }

  return (
    <div>
      {days.map((key) => {
        const incidents = byDay.get(key) ?? [];
        return (
          <div key={key} className="border-b border-border py-4 last:border-b-0">
            <h3 className="text-sm font-medium text-foreground">{day.format(new Date(`${key}T00:00:00Z`))}</h3>
            {incidents.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">No incidents reported.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {incidents.map((incident) => {
                  const started = new Date(incident.startedAt).getTime();
                  const ended = incident.resolvedAt ? new Date(incident.resolvedAt).getTime() : null;
                  return (
                    <li key={`${incident.service}-${incident.startedAt}`} className="flex items-start gap-2 text-sm">
                      <StatusDot state={ended ? "pending" : "down"} className="mt-1.5" />
                      <p className="min-w-0 text-muted-foreground">
                        <span className="font-medium text-foreground">{incident.service}</span>{" "}
                        {ended
                          ? `was down for ${formatDuration(ended - started)}, from ${clock.format(started)} to ${clock.format(ended)} UTC.`
                          : `has been down since ${clock.format(started)} UTC.`}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

export const updatedAt = (page: PublicStatusPage) =>
  `${day.format(new Date(page.generatedAt))}, ${clock.format(new Date(page.generatedAt))} UTC`;
