import Link from "next/link";
import { ChevronRight } from "lucide-react";

interface Props {
  title: React.ReactNode;
  /** Where this page sits, outermost first. */
  crumbs?: { label: string; href: string }[];
  /** Quiet text after the title. */
  note?: React.ReactNode;
  actions?: React.ReactNode;
  /** Lists run to the edges of the panel; everything else sits in a column. */
  body?: "full" | "wide" | "narrow";
  children: React.ReactNode;
}

const BODY = {
  full: "flex flex-1 flex-col pb-24 md:pb-16",
  wide: "mx-auto w-full max-w-5xl px-4 pb-24 pt-6 md:px-8 md:pt-8",
  narrow: "mx-auto w-full max-w-2xl px-4 pb-24 pt-5 md:max-w-[45rem] md:px-6 md:pt-8",
};

/** A page inside an organization: a slim bar that says where you are and what you can do, then the page. */
export default function Page({ title, crumbs = [], note, actions, body = "wide", children }: Props) {
  return (
    <main className="flex w-full min-w-0 flex-1 flex-col">
      <header className="z-20 flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-[var(--page)] px-4 py-2 md:sticky md:top-2 md:h-12 md:flex-nowrap md:rounded-t-xl md:px-6 md:py-0">
        <div className="flex min-w-0 flex-1 basis-40 items-center gap-1.5 text-sm">
          {crumbs.map((crumb, index) => (
            <span key={crumb.href} className="contents">
              <Link
                href={crumb.href}
                title={crumb.label}
                // The first, and any other short one, stays whole. What follows gives way before the title does.
                className={`relative max-w-40 ${index === 0 || crumb.label.length < 8 ? "shrink-0" : "min-w-12 shrink-[4]"} truncate rounded-md text-muted-foreground outline-none transition-colors duration-150 after:absolute after:-inset-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50`}
              >
                {crumb.label}
              </Link>
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            </span>
          ))}
          <h1 className="flex min-w-0 items-center gap-2 font-medium">{title}</h1>
          {note && <div className="ml-2 flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">{note}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-1.5 max-md:-mr-1 md:shrink-0">{actions}</div>}
      </header>
      <div className={BODY[body]}>{children}</div>
    </main>
  );
}

/** The bar over a group of rows in a list that runs to the panel's edges. */
export function GroupBar({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`relative flex h-10 items-center gap-2.5 border-b border-border bg-foreground/[0.03] px-4 md:px-6 ${className}`}>{children}</div>;
}
