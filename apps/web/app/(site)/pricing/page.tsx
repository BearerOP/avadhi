import type { Metadata } from "next";
import { ALSO, Bullets, DocHeader, DocPage, Facts, Section, SeeAlso } from "../../../components/marketing/Doc";
import { GITHUB_URL } from "../../../lib/site-pages";

const description = "Avadhi is free: 50 monitors per organization, checks as often as every minute, alerts by email, Slack, Discord and webhook, and 10 public status pages. There is no paid plan.";

export const metadata: Metadata = {
  title: "Pricing",
  description,
  alternates: { canonical: "/pricing" },
  openGraph: { title: "Avadhi pricing: free", description, url: "/pricing" },
};

export default function PricingPage() {
  return (
    <DocPage>
      <DocHeader kicker="Pricing" title="Avadhi is free." second={{ href: "/checks", label: "What it checks" }}>
        There is one plan and it costs nothing. An organization gets 50 monitors checked as often as every minute, alerts by email, Slack, Discord and webhook, and 10 public status pages. No card is asked for, and there is no paid plan to move to.
      </DocHeader>

      <Section title="What the free plan holds" note="Per organization. One person can own up to 5 organizations.">
        <Facts
          rows={[
            ["Price", "$0", "No trial that ends and no card."],
            ["Monitors", "50", "Web pages, ports and DNS records, in any mix."],
            ["How often", "1, 3, 5, 10 or 30 min", "Chosen per monitor. Five minutes unless you change it."],
            ["Status pages", "10", "Up to 30 services on each."],
            ["People", "100"],
            ["Teams", "20", "Each with its own alert levels."],
            ["Slack, Discord and webhook channels", "10 per team"],
            ["Alert emails", "200 a day", "Part of it is kept back for outages, so they still get through."],
            ["History", "90 days", "One bar a day on the dashboard and on status pages."],
          ]}
        />
      </Section>

      <Section title="What is included">
        <Bullets
          items={[
            <>
              <b>Checks</b> of web pages, TCP ports and DNS records every 1, 3, 5, 10 or 30 minutes.
            </>,
            <>
              <b>Alerts</b> by email, Slack, Discord or webhook, passed from one level to the next when nobody acknowledges.
            </>,
            <>
              <b>Incidents</b> opened after two failed checks and closed by the next good check. Both counts can be changed per monitor.
            </>,
            <>
              <b>Public status pages</b> with 90 days of history, shared by link or embedded with one line of script.
            </>,
            <>
              <b>Warnings before an SSL certificate expires</b>, 14, 7 and 1 days ahead.
            </>,
            <>
              <b>Organizations, teams and roles</b>, so the right people own the right monitors.
            </>,
          ]}
        />
      </Section>

      <Section title="Can I use it for work?">
        <p>Yes. Nothing in Avadhi limits it to personal projects, and a company can monitor its own sites and its customers&apos; with it.</p>
        <p>
          The code is open source under the MIT license, so you can also run Avadhi on your own server: <a href={GITHUB_URL}>github.com/BearerOP/avadhi</a>.
        </p>
      </Section>

      <Section title="Who Avadhi is not for">
        <Bullets
          items={[
            "Avadhi checks at most once a minute. If you need checks every 30 seconds or faster, it is not the right tool.",
            "Alerts go by email, Slack, Discord and webhook. Avadhi does not send SMS or call a phone.",
            "An organization holds 50 monitors. If you need hundreds in one place, it is not the right tool.",
            "Checks run from one location, in Singapore. If you need to check from several regions, it is not the right tool.",
            "There is no paid support and no uptime guarantee in writing.",
          ]}
        />
        <p>
          Avadhi is built by <a href="https://www.bearerop.in/?utm_source=avadhi">BearerOP</a>.
        </p>
      </Section>

      <SeeAlso links={[ALSO.checks, ALSO.alerts, ALSO.status]} />
    </DocPage>
  );
}
