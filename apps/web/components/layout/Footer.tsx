"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Logo from "./Logo";
import { inApp } from "./nav-links";
import { GITHUB_URL, SITE_PAGES } from "../../lib/site-pages";

interface FooterLink {
  href: string;
  label: string;
}

const COLUMNS: { title: string; links: FooterLink[] }[] = [
  { title: "Product", links: [...SITE_PAGES] },
  {
    title: "Resources",
    links: [
      { href: GITHUB_URL, label: "Source code" },
      { href: `${GITHUB_URL}/issues`, label: "Report a problem" },
      { href: `${GITHUB_URL}/blob/master/LICENSE`, label: "License" },
      { href: "/sitemap.xml", label: "Sitemap" },
    ],
  },
  {
    title: "Connect",
    links: [
      { href: "https://x.com/ankit_twt", label: "X" },
      { href: "https://www.linkedin.com/in/yadavankit189/", label: "LinkedIn" },
      { href: "https://github.com/BearerOP", label: "GitHub" },
    ],
  },
];

const linkLook = "rounded-sm text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50";

function FooterItem({ href, label }: FooterLink) {
  // Pages of this site change without a reload; everything else opens beside it.
  if (href.startsWith("/") && !href.endsWith(".xml")) {
    return (
      <Link href={href} className={linkLook}>
        {label}
      </Link>
    );
  }
  const outside = href.startsWith("http");
  return (
    <a href={href} className={linkLook} {...(outside ? { target: "_blank", rel: "noreferrer" } : {})}>
      {label}
    </a>
  );
}

/** The mark in a ring of its own name, like a maker's stamp. */
function Seal() {
  return (
    <div className="relative size-28 shrink-0 text-foreground sm:size-32" role="img" aria-label="Avadhi, uptime monitoring">
      <svg viewBox="0 0 120 120" className="size-full" aria-hidden="true">
        <defs>
          <path id="avadhi-seal-ring" d="M60 60m-44 0a44 44 0 1 1 88 0a44 44 0 1 1 -88 0" />
        </defs>
        <circle cx="60" cy="60" r="30" fill="none" stroke="currentColor" strokeOpacity="0.25" />
        {/* Stretched to the ring's whole length, so the words close the circle evenly. */}
        <text fill="currentColor" fontSize="10.5" fontWeight="500" className="font-mono uppercase">
          <textPath href="#avadhi-seal-ring" startOffset="0" textLength="272" lengthAdjust="spacing">
            Avadhi · Uptime monitoring ·
          </textPath>
        </text>
      </svg>
      <Logo className="absolute inset-0 m-auto size-7" />
    </div>
  );
}

export default function Footer() {
  // An organization's pages have no footer: they are the panel, to its edge.
  if (inApp(usePathname())) return null;
  return (
    <footer className="border-t border-border/70 font-mono text-xs uppercase tracking-[0.14em]">
      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-10 py-12 sm:py-14">
          <nav aria-label="Footer" className="grid flex-1 basis-full grid-cols-2 gap-x-8 gap-y-10 sm:max-w-2xl sm:basis-0 sm:grid-cols-3">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <h2 className="font-medium text-foreground">{column.title}</h2>
                <ul className="mt-4 space-y-3">
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <FooterItem {...link} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <Seal />
        </div>

        <div className="grid items-end gap-y-4 border-t border-border/70 py-6 text-foreground sm:grid-cols-[1fr_auto_1fr]">
          <p className="flex gap-6">
            <span>Copyright</span>
            <span suppressHydrationWarning>© {new Date().getFullYear()}</span>
          </p>
          <p className="sm:text-center">
            Designed and built by
            <br />
            <a href="https://www.bearerop.in/?utm_source=avadhi" target="_blank" rel="noreferrer" className="rounded-sm outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand/50">
              BearerOP
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
