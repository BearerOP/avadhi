import type { Metadata } from "next";
import Link from "next/link";
import { ALSO, Bullets, Code, DocHeader, DocPage, Facts, Section, SeeAlso, Steps, Ui } from "../../../components/marketing/Doc";

const description = "Avadhi alerts your team by email, Slack, Discord or webhook when a site, port or DNS record goes down, and passes the alert to the next person if nobody acknowledges. Free.";

export const metadata: Metadata = {
  title: "Slack, Discord and email alerts when your site goes down",
  description,
  alternates: { canonical: "/alerts" },
  openGraph: { title: "Get a Slack, Discord or email alert when your site goes down", description, url: "/alerts" },
};

// An example of alert levels, drawn as the dashboard lists them.
const LEVELS: { when: string; who: string; how: string }[] = [
  { when: "At once", who: "Team leads and responders", how: "Email" },
  { when: "After 10 minutes", who: "#ops-alerts", how: "Slack" },
  { when: "After 30 minutes", who: "The organization's owners", how: "Email" },
];

const WEBHOOK = `POST https://example.com/alerts
Content-Type: application/json
Avadhi-Signature: t=1766900000,v1=5f2b…

{
  "event": "incident.opened",
  "at": "2026-12-28T09:14:00.000Z",
  "test": false,
  "monitor": {
    "id": "…",
    "name": "API",
    "url": "https://api.example.com/health",
    "project": "Acme"
  },
  "incident": {
    "id": "…",
    "startedAt": "2026-12-28T09:09:00.000Z",
    "cause": "HTTP 503",
    "statusCode": 503,
    "url": "…"
  },
  "level": "1 of 3"
}`;

export default function AlertsPage() {
  return (
    <DocPage>
      <DocHeader kicker="Alerts" title="Get a Slack, Discord or email alert when your site goes down." second={{ href: "/checks", label: "What it checks" }}>
        Avadhi checks your web pages, ports and DNS records every 5 minutes or as often as every minute. When a check fails twice in a row, it opens an incident and alerts your team by email, Slack, Discord or webhook. If the first person does not acknowledge, the alert passes to the next.
      </DocHeader>

      <Section title="Set up a Slack or Discord alert" note="Email needs no setup: a team's leads and responders are emailed unless you choose otherwise.">
        <Steps
          items={[
            <>
              In Avadhi, open <Ui>Settings</Ui>, then <Ui>Teams</Ui>, and choose the team that owns the monitors.
            </>,
            <>
              Under <Ui>Channels</Ui>, press <Ui>Add channel</Ui> and choose Slack, Discord or Webhook.
            </>,
            <>
              Paste the webhook address. In Slack, create an app, turn on incoming webhooks and add one to a channel; the address starts with <b>https://hooks.slack.com/</b>. In Discord, edit the channel and open Integrations, then Webhooks; the address starts with <b>https://discord.com/api/webhooks/</b>.
            </>,
            <>Add the channel to an alert level, and choose who is told first and who is next if nobody acknowledges.</>,
            <>
              Send a test to the channel, or press <Ui>Send test alert</Ui> on a monitor to run the whole chain. A test says that it is a test, ends by itself after 30 minutes and does not count as downtime.
            </>,
          ]}
        />
        <p>Avadhi posts through webhooks. There is no Slack or Discord app to install and nothing to approve in a marketplace.</p>
      </Section>

      <Section title="Escalation" note="An example. Yours can have up to 5 levels.">
        <ol className="border-y border-border/70">
          {LEVELS.map((level, index) => (
            <li key={level.when} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-border/70 py-3 text-sm last:border-b-0">
              <span className="font-mono text-xs font-medium text-brand">Level {index + 1}</span>
              <span className="min-w-0">
                <span className="font-medium text-foreground">{level.who}</span>
                <span className="block text-[13px] leading-5 text-muted-foreground">{level.when}</span>
              </span>
              <span className="font-mono text-xs text-muted-foreground">{level.how}</span>
            </li>
          ))}
        </ol>
        <p>
          Each alert goes to one level at a time. The first level is told at once. For every later level you set how long Avadhi waits, in minutes from the start of the incident, up to 24 hours. A level can name people, roles in the team, any email address and channels.
        </p>
        <p>
          <b>Acknowledging stops the chain.</b> The alert carries an Acknowledge link that works without signing in. Someone who cannot take it presses &ldquo;I&apos;m unavailable&rdquo;, and the next level is told at once. If nobody acknowledges, the levels can start again, up to 3 times.
        </p>
        <p>
          <b>When the next check succeeds, the incident closes</b> and everyone who was alerted gets a &ldquo;Back up&rdquo; message that says how long it was down.
        </p>
      </Section>

      <Section title="What counts as down">
        <p>
          An HTTP status of 400 or above such as a 503, a timeout, a refused connection, an expired SSL certificate, a port that does not answer, or a DNS record that is missing or changed. Avadhi waits for two failed checks before it opens an incident, so a single blip does not wake anyone. You can change that to anything from 1 to 5 per monitor.
        </p>
        <p>
          The full list is on the <Link href="/checks">checks page</Link>.
        </p>
      </Section>

      <Section title="Webhooks" note="For your own server, or a tool Avadhi has no channel for.">
        <p>
          A webhook channel receives a POST with JSON for each event: <b>incident.opened</b>, <b>incident.escalated</b>, <b>incident.acknowledged</b>, <b>incident.resolved</b> and <b>certificate.expiring</b>. Each request is signed with HMAC-SHA256 in the Avadhi-Signature header, so your server can tell it came from Avadhi.
        </p>
        <Code label="An example webhook request">{WEBHOOK}</Code>
      </Section>

      <Section title="Limits">
        <Facts
          rows={[
            ["Alert levels", "5", "Each can name up to 10 people, roles, addresses or channels."],
            ["Channels", "10 per team"],
            ["Alert emails", "200 a day", "Per organization."],
            ["Price", "$0"],
          ]}
        />
      </Section>

      <Section title="Who it is not for">
        <Bullets
          items={[
            "Avadhi alerts by email, Slack, Discord and webhook. It does not call your phone, send SMS or send push notifications.",
            "There are no on-call rotations with calendars. The same levels apply at every hour, so if who is on call changes by the week, it is not the right tool.",
            "There are no maintenance windows. To keep a planned outage quiet, you pause the monitor.",
          ]}
        />
        <p>
          Price: free. See <Link href="/pricing">pricing</Link>.
        </p>
      </Section>

      <SeeAlso links={[ALSO.checks, ALSO.status, ALSO.pricing]} />
    </DocPage>
  );
}
