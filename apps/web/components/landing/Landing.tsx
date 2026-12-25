"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useSignIn } from "../../providers/sign-in";
import { button } from "../ui/styles";
import type { DayBucket, PublicStatusPage } from "../../lib/types";
import { OverallBanner, ServiceRows } from "../status/StatusBoard";
import HeroBackground from "./HeroBackground";
import Bento from "./bento/Bento";
import StretchyFooter from "../footer/StretchyFooter";
import "./perspective.css";

// The headline enters word by word; the line under it and each button follow as their own beats.
const HEADLINE = "Know when your site is down.".split(" ");
const AFTER_HEADLINE = HEADLINE.length * 80;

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

export default function Landing() {
  const { status } = useSession();
  const { openSignIn } = useSignIn();
  const signedIn = status === "authenticated";

  // The example board is laid down in layers the first time it is on screen.
  const scene = useRef<HTMLDivElement>(null);
  const [sceneIn, setSceneIn] = useState(false);
  useEffect(() => {
    const node = scene.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setSceneIn(true);
        observer.disconnect();
      },
      { threshold: 0.35 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <main>
      {/* The navbar floats, so the hero slides up behind it and fills the whole screen. */}
      <section className="relative isolate -mt-[calc(3.5rem+1px)] flex min-h-dvh items-center overflow-clip pt-[calc(3.5rem+1px)]">
        <HeroBackground />
        <div className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 sm:py-24">
          <h1 className="max-w-2xl text-balance text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
            {HEADLINE.map((word, i) => (
              <span key={i}>
                <span className="av-enter inline-block" style={{ animationDelay: `${i * 80}ms` }}>
                  {word}
                </span>
                {i < HEADLINE.length - 1 ? " " : null}
              </span>
            ))}
          </h1>
          <p
            className="av-enter mt-5 max-w-xl text-pretty text-base text-foreground/75 sm:text-lg"
            style={{ animationDelay: `${AFTER_HEADLINE}ms` }}
          >
            Uptime checks as often as every minute, alerts for your team, and a status page to share.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {/* One slot for both buttons, so nothing moves when the session resolves. */}
            <span className="av-enter inline-flex" style={{ animationDelay: `${AFTER_HEADLINE + 100}ms` }}>
            {signedIn ? (
              <Link href="/dashboard" className={`${button.primary} h-11 px-6 text-[15px]`}>
                Open dashboard
                <ChevronRight />
              </Link>
            ) : (
              <button type="button" onClick={() => openSignIn()} className={`${button.primary} h-11 px-6 text-[15px]`}>
                Start monitoring
                <ChevronRight />
              </button>
            )}
            </span>
            <span className="av-enter inline-flex" style={{ animationDelay: `${AFTER_HEADLINE + 200}ms` }}>
              <a
                href="#status-page"
                onClick={(event) => {
                  // Glide there; with reduced motion the browser's own jump stays.
                  const target = document.getElementById("status-page");
                  if (!target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
                  event.preventDefault();
                  target.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className={`${button.secondary} h-11 px-6 text-[15px]`}
              >
                See a status page
              </a>
            </span>
          </div>
        </div>
      </section>

      <section id="status-page" className="mx-auto w-full max-w-5xl scroll-mt-20 px-4 pt-20 sm:px-6 sm:pt-28">
        <div className="grid items-center gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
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

          {/* The real board, shown as a tilted product shot that runs off its frame. */}
          <figure>
            <div ref={scene} data-in={sceneIn || undefined} className="av-scene" role="img" aria-label="An example status page: all systems operational, with ninety days of history for three services.">
              <div className="av-scene__view" aria-hidden="true">
                <div className="av-scene__plane">
                  <div className="av-scene__panel av-scene__panel--board">
                    <OverallBanner page={EXAMPLE} />
                    <ServiceRows page={EXAMPLE} compact />
                  </div>
                </div>
              </div>
            </div>
            <figcaption className="mt-3 text-center text-xs text-muted-foreground">An example with made-up data.</figcaption>
          </figure>
        </div>
      </section>

      <section className="mx-auto w-full max-w-5xl px-4 py-20 sm:px-6 sm:py-28" aria-label="What Avadhi does">
        <Bento />
      </section>
      {/* Only here: pull past the end and teal stretches up from the floor. */}
      <StretchyFooter />
    </main>
  );
}
