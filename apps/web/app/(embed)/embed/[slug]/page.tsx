import type { Metadata } from "next";
import { loadStatusPage } from "../../../../lib/status-page";
import { OVERALL, StatusDot } from "../../../../components/uptime/Status";
import { ServiceRows } from "../../../../components/status/StatusBoard";
import EmbedResizer from "../../../../components/status/EmbedResizer";
import Logo from "../../../../components/layout/Logo";

export const revalidate = 60;
export const generateStaticParams = async () => [];

export const metadata: Metadata = { title: "Status", robots: { index: false } };

export default async function EmbedPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await loadStatusPage(slug);

  return (
    <div className="p-px">
      <EmbedResizer slug={slug} />
      <div className="overflow-clip rounded-2xl border border-border bg-surface">
        {page ? (
          <>
            <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-3.5">
              <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
                <StatusDot state={OVERALL[page.overall].tone} pulse />
                <span className="truncate">{OVERALL[page.overall].title}</span>
              </p>
              <a
                href={`/status/${page.slug}`}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
              >
                Details
              </a>
            </div>
            <ServiceRows page={page} compact />
          </>
        ) : (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">This status page is not available.</p>
        )}
        <a
          href="https://avadhi.bearerop.in/?utm_source=status-widget"
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-1.5 border-t border-border py-2.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <Logo className="size-3" />
          Powered by Avadhi
        </a>
      </div>
    </div>
  );
}
