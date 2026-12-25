import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadStatusPage } from "../../../../lib/status-page";
import { OVERALL } from "../../../../components/uptime/Status";
import { OverallBanner, PastIncidents, ServiceRows, updatedAt } from "../../../../components/status/StatusBoard";
import ThemeToggle from "../../../../components/layout/ThemeToggle";
import Logo from "../../../../components/layout/Logo";

// Rebuilt at most once a minute, and at once when its owner saves a change
// (app/api/status/revalidate). Visitors never wait on the database.
export const revalidate = 60;
export const generateStaticParams = async () => [];

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadStatusPage(slug);
  if (!page) return { title: "Status page not found", robots: { index: false } };
  const description = page.description ?? `${OVERALL[page.overall].title}. Live status and 90 days of uptime history.`;
  return {
    metadataBase: new URL("https://avadhi.bearerop.in"),
    title: page.title,
    description,
    icons: [{ rel: "icon", type: "image/x-icon", url: "/favicon.ico" }],
    openGraph: { title: page.title, description, type: "website", url: `/status/${page.slug}` },
  };
}

export default async function StatusPage({ params }: Props) {
  const { slug } = await params;
  const page = await loadStatusPage(slug);
  if (!page) notFound();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4 sm:px-6">
      <header className="flex items-start justify-between gap-4 pb-8 pt-10 sm:pt-14">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{page.title}</h1>
          {page.description && <p className="mt-2 text-sm text-muted-foreground sm:text-base">{page.description}</p>}
        </div>
        <ThemeToggle className="-mr-2 shrink-0" />
      </header>

      <main className="flex-1">
        <OverallBanner page={page} />

        <section className="mt-6 rounded-2xl border border-border bg-surface" aria-label="Services">
          <ServiceRows page={page} />
        </section>

        <section className="mt-12">
          <h2 className="border-b border-border pb-3 text-lg font-semibold">Past incidents</h2>
          <PastIncidents page={page} />
        </section>
      </main>

      <footer className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border py-6 text-xs text-muted-foreground">
        <p>Updated {updatedAt(page)}. Checked every five minutes.</p>
        <a
          href="https://avadhi.bearerop.in/?utm_source=status-page"
          className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
        >
          <Logo className="size-3.5" />
          Powered by Avadhi
        </a>
      </footer>
    </div>
  );
}
