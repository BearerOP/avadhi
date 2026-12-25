import Link from "next/link";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";

/** What a settings page says about itself. */
export interface Frame {
  title: string;
  description?: React.ReactNode;
  /** `phoneOnly` where the sidebar already leads there. */
  back: { label: string; href: string; phoneOnly?: boolean } | null;
}

interface PageProps extends Frame {
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/** A settings page: one narrow column with a large title. */
export function SettingsPage({ title, description, actions, back, children }: PageProps) {
  return (
    <main className="relative flex w-full min-w-0 flex-1 flex-col">
      {back && (
        <Link
          href={back.href}
          className={`flex h-12 w-fit items-center gap-1.5 px-4 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50 md:absolute md:left-2 md:top-0 ${back.phoneOnly ? "md:hidden" : ""}`}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className={`mx-auto w-full max-w-2xl px-4 pb-24 md:px-6 md:pt-20 ${back ? "pt-4" : "pt-8"}`}>
        <div className="mb-8 flex min-h-9 flex-wrap items-start justify-between gap-x-6 gap-y-4 md:mb-10">
          <div className="min-w-0 flex-1 basis-60">
            <h1 className="truncate text-2xl font-semibold tracking-tight" title={title}>
              {title}
            </h1>
            <div className="mt-1.5 min-h-5 text-sm text-muted-foreground text-pretty">{description}</div>
          </div>
          {actions}
        </div>
        {children}
      </div>
    </main>
  );
}

/** A titled part of a settings page. */
export function Group({ title, note, aside, children }: { title?: string; note?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-10 first:mt-0" aria-label={title}>
      {title && (
        <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-40">
            <h2 className="text-[15px] font-semibold">{title}</h2>
            {note && <p className="mt-0.5 text-sm text-muted-foreground text-pretty">{note}</p>}
          </div>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** A card of rows, with lines between them that stop short of its edges. */
export const Rows = ({ children }: { children: React.ReactNode }) => (
  <ul className="overflow-clip rounded-xl border border-border bg-surface [&>li+li]:before:absolute [&>li+li]:before:inset-x-4 [&>li+li]:before:top-0 [&>li+li]:before:h-px [&>li+li]:before:bg-border [&>li]:relative">{children}</ul>
);

const Tile = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-muted-foreground" aria-hidden="true">
    <Icon className="size-4" />
  </span>
);

const Words = ({ title, description }: { title: string; description?: React.ReactNode }) => (
  <span className="block min-w-0 flex-1 basis-40">
    <span className="block truncate text-sm font-medium" title={title}>
      {title}
    </span>
    {description && <span className="mt-0.5 block text-[13px] text-muted-foreground text-pretty">{description}</span>}
  </span>
);

/** A row that leads somewhere. */
export function LinkRow({ href, icon, title, description, value }: { href: string; icon: LucideIcon; title: string; description?: string; value?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="group flex min-h-16 items-center gap-3.5 px-4 py-3 outline-none transition-colors duration-150 hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.05]">
        <Tile icon={icon} />
        <Words title={title} description={description} />
        {value !== undefined && <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">{value}</span>}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** A row with something to do at its end. */
export function ActionRow({ icon, title, description, children }: { icon?: LucideIcon; title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    // On a phone the words take the row, and what can be done sits under them.
    <li className="flex min-h-16 flex-wrap gap-x-3.5 gap-y-3 px-4 py-3 sm:flex-nowrap sm:items-center">
      {icon && <Tile icon={icon} />}
      <Words title={title} description={description} />
      <div className={`max-sm:basis-full ${icon ? "max-sm:pl-[3.125rem]" : ""}`}>{children}</div>
    </li>
  );
}
