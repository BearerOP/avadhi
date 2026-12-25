"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowRight } from "lucide-react";
import { useSignIn } from "../../providers/sign-in";
import { button } from "../ui/styles";
import type { DayBucket, PublicStatusPage } from "../../lib/types";
import { OverallBanner, ServiceRows } from "../status/StatusBoard";
import HeroBackground from "./HeroBackground";

// An example page, so visitors see the real components with believable data.
// Days are counted back from today; the outages are fixed, not random.
function exampleDays(outages: Record<number, [up: number, down: number]>): DayBucket[] {
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  return Array.from({ length: 90 }, (_, index) => {
    const back = 89 - index;
    const [up, down] = outages[back] ?? [288, 0];
    return {
      date: new Date(today - back * 86_400_000).toISOString().slice(0, 10),
      up,
      down,
      avgMs: 180 + ((index * 37) % 60),
    };
  });
}

const EXAMPLE: PublicStatusPage = {
  slug: "example",
  title: "Acme status",
  description: null,
  overall: "operational",
  generatedAt: new Date(0).toISOString(),
  incidents: [],
  services: [
    { name: "Website", status: "up", lastCheckedAt: null, uptime90: 100, days: exampleDays({}) },
    { name: "API", status: "up", lastCheckedAt: null, uptime90: 99.93, days: exampleDays({ 61: [286, 2], 23: [272, 16] }) },
    { name: "Dashboard", status: "up", lastCheckedAt: null, uptime90: 99.71, days: exampleDays({ 44: [230, 58], 43: [281, 7], 9: [287, 1] }) },
  ],
};

const POINTS = [
  { title: "Checked every five minutes", body: "Status code and response time, every time." },
  { title: "Ninety days at a glance", body: "One bar per day. Bad days stand out." },
  { title: "A status page that is yours", body: "Pick the services. Addresses stay private." },
];

export default function Landing() {
  const { status } = useSession();
  const { openSignIn } = useSignIn();
  const signedIn = status === "authenticated";

  return (
    <main>
      <section className="relative isolate overflow-clip">
        <HeroBackground />
        <div className="mx-auto w-full max-w-5xl px-4 pb-16 pt-20 sm:px-6 sm:pb-24 sm:pt-28">
          <h1 className="max-w-2xl text-balance text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
            Know when your site is down.
          </h1>
          <p className="mt-5 max-w-xl text-pretty text-base text-foreground/75 sm:text-lg">
            Uptime checks every five minutes, with a status page to share.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {/* One slot for both buttons, so nothing moves when the session resolves. */}
            {signedIn ? (
              <Link href="/dashboard" className={`${button.primary} h-11 px-6 text-[15px]`}>
                Open dashboard
                <ArrowRight />
              </Link>
            ) : (
              <button type="button" onClick={openSignIn} className={`${button.primary} h-11 px-6 text-[15px]`}>
                Start monitoring
                <ArrowRight />
              </button>
            )}
            <a href="#status-page" className={`${button.secondary} h-11 px-6 text-[15px]`}>
              See a status page
            </a>
          </div>
        </div>
      </section>

      <section id="status-page" className="mx-auto w-full max-w-5xl scroll-mt-20 px-4 sm:px-6">
        <div className="grid items-start gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="lg:pt-6">
            <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
              A status page people can read.
            </h2>
            <p className="mt-3 text-pretty text-muted-foreground">
              Share the link, or embed it with one line.
            </p>
            <pre className="mt-6 overflow-x-auto rounded-xl border border-border bg-surface p-4 font-mono text-xs leading-relaxed text-foreground">
              <code>
                {'<script async\n  src="https://avadhi.bearerop.in/embed.js"\n  data-slug="acme"></script>'}
              </code>
            </pre>
          </div>

          <figure>
            <div className="rounded-2xl border border-border bg-surface p-3 shadow-xl shadow-teal-950/[0.04] sm:p-4 dark:shadow-black/30">
              <OverallBanner page={EXAMPLE} />
              <ServiceRows page={EXAMPLE} compact />
            </div>
            <figcaption className="mt-3 text-center text-xs text-muted-foreground">An example with made-up data.</figcaption>
          </figure>
        </div>
      </section>

      <section className="mx-auto w-full max-w-5xl px-4 py-20 sm:px-6 sm:py-28">
        <dl className="grid gap-x-10 gap-y-10 border-t border-border pt-10 sm:grid-cols-3">
          {POINTS.map((point) => (
            <div key={point.title}>
              <dt className="text-base font-semibold">{point.title}</dt>
              <dd className="mt-2 text-pretty text-sm leading-relaxed text-muted-foreground">{point.body}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
