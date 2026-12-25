"use client";

import { MAILS_LOW, useOrgSlug, type UsageDto, type UsageKey } from "../../lib/org";
import { useApi } from "../../lib/use-data";

const ROWS: { key: UsageKey; label: string }[] = [
  { key: "monitors", label: "Monitors" },
  { key: "members", label: "Members" },
  { key: "teams", label: "Teams" },
  { key: "statusPages", label: "Status pages" },
  { key: "emails", label: "Emails today" },
];

export const useUsage = () => {
  const slug = useOrgSlug();
  return useApi<UsageDto>(slug ? `/org/${slug}/usage` : null);
};

/** How much of its limits the organization uses. */
export default function Usage() {
  const { data } = useUsage();
  return (
    <section className="mt-10 border-t border-border pt-6">
      <h2 className="text-sm font-medium">Usage</h2>
      <dl className="mt-3 space-y-3">
        {ROWS.map(({ key, label }) => {
          const row = data?.[key];
          const share = row ? Math.min(1, row.used / row.limit) : 0;
          return (
            <div key={key}>
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono tabular-nums">
                  {row ? row.used.toLocaleString("en") : "–"}
                  <span className="text-muted-foreground"> / {row ? row.limit.toLocaleString("en") : "–"}</span>
                </dd>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-foreground/[0.08]" aria-hidden="true">
                <div className={`h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${share >= 1 ? "bg-down" : share >= MAILS_LOW ? "bg-minor" : "bg-brand"}`} style={{ width: `${share * 100}%` }} />
              </div>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** Shown where alerts are set up, once most of the day's emails are gone. */
export function MailWarning() {
  const emails = useUsage().data?.emails;
  if (!emails || emails.used < emails.limit * MAILS_LOW) return null;
  const spent = emails.used >= emails.limit;
  return (
    <p role="status" className={`mb-4 rounded-xl border px-4 py-3 text-sm text-pretty ${spent ? "border-red-500/40 bg-red-500/[0.07]" : "border-amber-500/40 bg-amber-500/[0.07]"}`}>
      <span className="font-medium">{spent ? "Today's emails are used up." : `${emails.used} of ${emails.limit} emails are used today.`}</span>{" "}
      <span className="text-muted-foreground">
        {spent ? "Nobody is alerted by email until midnight UTC. Slack, Discord and webhooks still work." : "The rest are kept for outages. Slack, Discord and webhooks have no limit."}
      </span>
    </p>
  );
}
