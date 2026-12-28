import type { Metadata } from "next";
import Link from "next/link";
import { ALSO, Bullets, DocHeader, DocPage, Facts, Section, SeeAlso } from "../../../components/marketing/Doc";

const description = "Avadhi checks web pages, TCP ports and DNS records every 1 to 30 minutes and alerts you by email, Slack, Discord or webhook when one fails. Free for 50 monitors.";

export const metadata: Metadata = {
  title: "Monitor web pages, ports and DNS records",
  description,
  alternates: { canonical: "/checks" },
  openGraph: { title: "Monitor web pages, ports and DNS records in one place", description, url: "/checks" },
};

const KINDS: { kind: string; does: string; down: string }[] = [
  { kind: "Web page", does: "Requests a URL and records the HTTP status and the response time.", down: "A status of 400 or above, a timeout, a refused connection, or an SSL certificate that is expired or invalid." },
  { kind: "Text on a page", does: "Requests a URL and looks for a piece of text in the page.", down: "The text is missing. Or the other way round: the text is there when it should not be." },
  { kind: "Status code", does: "Requests a URL and compares the status with the codes you list.", down: "Any status that is not on your list, such as a 200 where you expect a 204." },
  { kind: "Port", does: "Opens a TCP connection to a host and port, such as 5432 or 22.", down: "The port does not accept the connection in time." },
  { kind: "DNS record", does: "Looks up an A, AAAA, CNAME, MX, NS or TXT record of a name.", down: "There is no such record, or it no longer has the value you expect." },
];

export default function ChecksPage() {
  return (
    <DocPage>
      <DocHeader kicker="Checks" title="Monitor web pages, ports and DNS records in one place." second={{ href: "/alerts", label: "How alerts work" }}>
        Avadhi checks three kinds of things, every 5 minutes or as often as every minute, and alerts you by email, Slack, Discord or webhook when one fails.
      </DocHeader>

      <Section title="What counts as down" note="Each monitor is one of these.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] border-y border-border/70 text-left text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="w-[22%] py-2.5 pr-4 font-medium">Monitor</th>
                <th scope="col" className="w-[39%] py-2.5 pr-4 font-medium">What Avadhi does</th>
                <th scope="col" className="py-2.5 font-medium">Counts as down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70 border-t border-border/70 align-top leading-6">
              {KINDS.map((row) => (
                <tr key={row.kind}>
                  <th scope="row" className="py-3 pr-4 font-semibold text-foreground">{row.kind}</th>
                  <td className="py-3 pr-4">{row.does}</td>
                  <td className="py-3">{row.down}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Web pages">
        <p>
          Avadhi requests a URL and records the HTTP status and how long each part of the request took: the DNS lookup, the connection, TLS, the wait for the first byte and the transfer. A 404, a 500, a 503 or any other status from 400 up counts as a failure. So does a request that takes longer than the timeout, which is 20 seconds unless you set it, up to 30.
        </p>
        <p>You can choose the method, send up to 10 headers, a body and a user name with a password, and say whether redirects are followed. Passwords and header values are stored encrypted.</p>
        <p>
          <b>SSL certificates</b> are read on every HTTPS check. An expired or invalid certificate fails the check, and Avadhi warns you 14, 7 and 1 days before one expires.
        </p>
      </Section>

      <Section title="Ports">
        <p>
          Avadhi connects to a host and TCP port, such as a database on <b>5432</b>, SSH on <b>22</b> or a mail server on <b>587</b>, and alerts you if the port stops accepting connections. Any port from 1 to 65535 works.
        </p>
      </Section>

      <Section title="DNS records">
        <p>
          Avadhi looks up one record of a name and alerts you if the record is gone. If you enter the value you expect, it also alerts you when the record no longer matches it, which catches a changed IP address or a mail record pointed somewhere else.
        </p>
        <Facts
          rows={[
            ["Record types", "A, AAAA, CNAME, MX, NS, TXT"],
            ["Expected value", "optional", "A TXT record matches when it contains the value. The others must be equal to it."],
          ]}
        />
      </Section>

      <Section title="How often, and when an incident opens">
        <Facts
          rows={[
            ["Check every", "1, 3, 5, 10 or 30 min", "Five minutes unless you change it."],
            ["Incident opens after", "2 failed checks", "So a single blip does not wake anyone. Can be 1 to 5."],
            ["Incident closes after", "1 good check", "Can be 1 to 5."],
            ["History", "90 days"],
            ["Checked from", "Singapore", "One location."],
          ]}
        />
        <p>
          All three kinds show up on the same dashboard and the same <Link href="/status-pages">public status page</Link>, with 90 days of history.
        </p>
      </Section>

      <Section title="Who it is not for">
        <Bullets
          items={[
            "Avadhi checks from outside your network. If a port or a host name is only reachable inside a private network, Avadhi cannot reach it.",
            "Avadhi does not check UDP ports and does not send ICMP pings.",
            "It does not wait for a signal from your own jobs, so it cannot tell you that a cron job or a backup did not run.",
            "Checks run from one location. If you need to compare several regions, it is not the right tool.",
          ]}
        />
        <p>
          Price: free for 50 monitors. See <Link href="/pricing">pricing</Link>.
        </p>
      </Section>

      <SeeAlso links={[ALSO.alerts, ALSO.status, ALSO.pricing]} />
    </DocPage>
  );
}
