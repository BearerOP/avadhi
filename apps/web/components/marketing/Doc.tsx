import Link from "next/link";
import type { ReactNode } from "react";
import { button } from "../ui/styles";
import StartButton from "./StartButton";

// The pages that say what Avadhi does, in words a person or a search engine
// can quote. One column of text beside its headings, ruled, with no cards:
// the only framed things are pictures of the product and code to copy.

// The same entrance as the home page's hero: the headline comes in word by
// word, and the line under it and the buttons follow as their own beats.
const WORD_MS = 80;

/** The top of a page: what it is about, in one sentence, and the way in. */
export function DocHeader({ kicker, title, children, second }: { kicker: string; title: string; children: ReactNode; second?: { href: string; label: string } }) {
  const words = title.split(" ");
  const after = (words.length + 1) * WORD_MS;
  return (
    <header className="pb-14 pt-14 sm:pb-20 sm:pt-20">
      <p className="av-enter font-mono text-xs uppercase tracking-[0.14em] text-brand">{kicker}</p>
      <h1 className="mt-4 max-w-3xl text-balance text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
        {words.map((word, index) => (
          <span key={index}>
            <span className="av-enter inline-block" style={{ animationDelay: `${(index + 1) * WORD_MS}ms` }}>
              {word}
            </span>
            {index < words.length - 1 ? " " : null}
          </span>
        ))}
      </h1>
      <p className="av-enter mt-5 max-w-2xl text-pretty text-base text-foreground/75 sm:text-lg" style={{ animationDelay: `${after}ms` }}>
        {children}
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <span className="av-enter inline-flex" style={{ animationDelay: `${after + 100}ms` }}>
          <StartButton />
        </span>
        {second && (
          <span className="av-enter inline-flex" style={{ animationDelay: `${after + 200}ms` }}>
            <Link href={second.href} className={`${button.secondary} h-11 px-6 text-[15px]`}>
              {second.label}
            </Link>
          </span>
        )}
      </div>
    </header>
  );
}

export function DocPage({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-5xl px-4 pb-20 sm:px-6 sm:pb-28">{children}</main>;
}

/** A heading on the left that stays in view while its text is read. */
export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-14 gap-y-5 border-t border-border/70 py-12 sm:py-14 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <h2 className="text-balance text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
        {note && <p className="mt-2 text-pretty text-sm text-muted-foreground">{note}</p>}
      </div>
      <div className="min-w-0 space-y-4 text-pretty text-[15px] leading-7 text-foreground/80 [&_a]:text-brand [&_a]:underline-offset-4 hover:[&_a]:underline [&_b]:font-semibold [&_b]:text-foreground">{children}</div>
    </section>
  );
}

/** Label and value, one ruled line each. Figures are set in the mono face. */
export function Facts({ rows }: { rows: [label: string, value: ReactNode, note?: string][] }) {
  return (
    <dl className="divide-y divide-border/70 border-y border-border/70">
      {rows.map(([label, value, note]) => (
        <div key={label} className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-baseline gap-x-6 py-3">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-sm text-foreground">
            <span className="font-mono text-[13px] font-medium">{value}</span>
            {note && <span className="mt-0.5 block text-[13px] leading-5 text-muted-foreground">{note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item, index) => (
        <li key={index} className="relative pl-5 before:absolute before:left-0 before:top-[0.8em] before:size-1.5 before:-translate-y-1/2 before:rounded-full before:bg-brand">
          {item}
        </li>
      ))}
    </ul>
  );
}

export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-4">
      {items.map((item, index) => (
        <li key={index} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3">
          <span className="mt-0.5 flex size-6 items-center justify-center rounded-full bg-brand/10 font-mono text-xs font-semibold text-brand" aria-hidden="true">
            {index + 1}
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ol>
  );
}

export function Code({ children, label }: { children: string; label?: string }) {
  return (
    <pre aria-label={label} className="overflow-x-auto rounded-xl border border-border bg-surface p-4 font-mono text-xs leading-relaxed text-foreground">
      <code>{children}</code>
    </pre>
  );
}

/** What the page's subject is called in the product: a button, a menu, a field. */
export function Ui({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap rounded-md border border-border bg-surface px-1.5 py-0.5 text-[13px] font-medium text-foreground">{children}</span>;
}

/** The end of every page: where the rest is. */
export function SeeAlso({ links }: { links: { href: string; label: string; line: string }[] }) {
  return (
    <nav aria-label="More about Avadhi" className="border-t border-border/70 pt-10">
      <ul className="grid gap-x-10 gap-y-6 sm:grid-cols-3">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="group block outline-none">
              <span className="text-[15px] font-semibold text-foreground underline-offset-4 group-hover:underline group-focus-visible:underline">{link.label}</span>
              <span className="mt-1 block text-pretty text-sm text-muted-foreground">{link.line}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const ALSO = {
  checks: { href: "/checks", label: "Checks", line: "Web pages, ports and DNS records, as often as every minute." },
  alerts: { href: "/alerts", label: "Alerts", line: "Email, Slack, Discord and webhooks, one level after another." },
  status: { href: "/status-pages", label: "Status pages", line: "Ninety days of history, shared by link or embedded." },
  pricing: { href: "/pricing", label: "Pricing", line: "Free, with the limits written down." },
};
