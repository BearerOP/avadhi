"use client";

import { useState } from "react";
import { useApi } from "../../lib/use-data";

interface SiteMeta {
  title: string | null;
  description: string | null;
  image: string | null;
}

/**
 * What the monitored site says about itself: its share image, title and
 * description. The words come from someone else's page, so they are only ever
 * shown as text, and the block has a fixed size so the page below it never
 * moves when the answer arrives.
 */
export default function SitePreview({ id, url }: { id: string; url: string }) {
  // A site's title and image rarely change; one read per visit is enough.
  const { data, error } = useApi<SiteMeta>(`/website/${id}/meta`, {
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });
  const [failedImage, setFailedImage] = useState<string | null>(null);

  const loading = data === undefined && !error;
  const image = data?.image && data.image !== failedImage ? data.image : null;
  const empty = !loading && !data?.title && !data?.description && !image;
  if (empty) return null;

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="mt-5 flex items-center gap-4 rounded-xl border border-border bg-surface p-3 outline-none transition-colors duration-150 hover:bg-foreground/[0.025] focus-visible:ring-2 focus-visible:ring-brand/50"
    >
      {/* 1200 x 630, the share image's own shape. */}
      <div className="aspect-[1200/630] w-32 shrink-0 overflow-hidden rounded-lg bg-foreground/[0.06] sm:w-44">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailedImage(image)}
            className="size-full object-cover"
          />
        ) : (
          loading && <div className="size-full animate-pulse bg-foreground/[0.06]" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {loading ? (
          <div className="animate-pulse">
            <div className="h-4 w-40 max-w-full rounded bg-foreground/10" />
            <div className="mt-2.5 h-3 w-full max-w-sm rounded bg-foreground/[0.07]" />
            <div className="mt-1.5 h-3 w-2/3 max-w-xs rounded bg-foreground/[0.07]" />
          </div>
        ) : (
          <>
            <p className="line-clamp-1 text-sm font-medium text-foreground" title={data?.title ?? undefined}>
              {data?.title || "Untitled page"}
            </p>
            {data?.description && (
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground" title={data.description}>
                {data.description}
              </p>
            )}
          </>
        )}
      </div>
    </a>
  );
}
