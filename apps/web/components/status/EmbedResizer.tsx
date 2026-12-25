"use client";

import { useEffect } from "react";

/**
 * Tells the page that embeds the widget how tall it is, so embed.js can size
 * the frame to fit and no scrollbar appears inside it. Only a height is sent.
 */
export default function EmbedResizer({ slug }: { slug: string }) {
  useEffect(() => {
    if (window.parent === window) return;
    const post = () =>
      window.parent.postMessage(
        { type: "avadhi:status-height", slug, height: Math.ceil(document.documentElement.getBoundingClientRect().height) },
        "*"
      );
    const observer = new ResizeObserver(post);
    observer.observe(document.documentElement);
    post();
    return () => observer.disconnect();
  }, [slug]);

  return null;
}
