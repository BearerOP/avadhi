import type { Metadata } from "next";
import Link from "next/link";
import ExampleBoard from "../../../components/marketing/ExampleBoard";
import { ALSO, Bullets, Code, DocHeader, DocPage, Facts, Section, SeeAlso } from "../../../components/marketing/Doc";

const description = "Avadhi gives you a public status page with 90 days of uptime history, one bar per day, for each service you monitor. Share it by link or embed it with one line of script. Free.";

export const metadata: Metadata = {
  title: "A public status page you can share or embed",
  description,
  alternates: { canonical: "/status-pages" },
  openGraph: { title: "A public status page you can share or embed", description, url: "/status-pages" },
};

const EMBED = `<script async
  src="https://avadhi.bearerop.in/embed.js"
  data-slug="your-slug"></script>`;

const BADGE = `<img src="https://avadhi.bearerop.in/api/badge/your-slug" alt="Status">`;

export default function StatusPagesPage() {
  return (
    <DocPage>
      <DocHeader kicker="Status pages" title="A public status page you can share or embed." second={{ href: "/pricing", label: "See pricing" }}>
        Avadhi gives you a public status page that shows 90 days of uptime history, one bar per day, for each service you monitor. Share it by link, or embed it on your own website with one line of script.
      </DocHeader>

      <Section title="What the page shows" note="This is the real board, as your visitors see it.">
        <ExampleBoard />
        <Bullets
          items={[
            "Each service, whether it is operational right now, and its uptime over the last 90 days.",
            "One bar per day for 90 days, so visitors can see when something went wrong.",
            "The incidents of the last seven days. They open by themselves when a check fails twice and close on the next good check.",
            "One line at the top that sums it up, such as “All systems operational”.",
          ]}
        />
        <p>You choose which monitors are on the page, their order, and the name each one is shown under. The page is refreshed at most a minute after anything changes.</p>
      </Section>

      <Section title="How to embed it">
        <p>Add this to any page on your site, where the status should appear:</p>
        <Code label="The embed code">{EMBED}</Code>
        <p>
          Replace <b>your-slug</b> with the name of your status page. The widget sizes itself to its content and follows the visitor&apos;s light or dark theme. It runs in a frame, so it cannot read or change the page around it.
        </p>
        <Facts
          rows={[
            ["data-slug", "your-slug", "The name of the page. Required."],
            ["data-theme", "light | dark", "Fixed colours. Without it, the visitor's system decides."],
            ["data-width", "480px", "The widest the widget may grow. Without it, the full width of its container."],
          ]}
        />
      </Section>

      <Section title="Share it by link">
        <p>
          Every status page has its own address, <b>avadhi.bearerop.in/status/your-slug</b>, that anyone can open without an account.
        </p>
        <p>For a README or a footer there is also a small badge that says “status: operational” and changes with the page:</p>
        <Code label="The badge code">{BADGE}</Code>
      </Section>

      <Section title="No separate monitoring tool">
        <p>
          The status page is fed by Avadhi&apos;s own <Link href="/checks">checks of your web pages, ports and DNS records</Link>, every 5 minutes or as often as every minute. Nothing has to be updated by hand when a service goes down or comes back.
        </p>
      </Section>

      <Section title="Limits">
        <Facts
          rows={[
            ["Status pages", "10", "Per organization."],
            ["Services on a page", "30"],
            ["History", "90 days"],
            ["Price", "$0"],
          ]}
        />
      </Section>

      <Section title="Who it is not for">
        <Bullets
          items={[
            "The page lives at avadhi.bearerop.in. It cannot be put on your own domain, such as status.example.com; to show it on your site, embed it.",
            "It shows only services you monitor with Avadhi. If you need a status page for services checked elsewhere, it is not the right tool.",
            "Visitors cannot subscribe to updates by email.",
            "Every status page is public. There are no private or password-protected pages.",
          ]}
        />
        <p>
          Price: free, for up to 10 pages. See <Link href="/pricing">pricing</Link>.
        </p>
      </Section>

      <SeeAlso links={[ALSO.checks, ALSO.alerts, ALSO.pricing]} />
    </DocPage>
  );
}
