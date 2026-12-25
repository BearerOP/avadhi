"use client";

import { useState } from "react";

const initials = (name?: string | null, email?: string | null) => {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? [words[0], words[words.length - 1]].map((word) => Array.from(word ?? "")[0] ?? "")
      : [Array.from(words[0] ?? email ?? "?")[0] ?? "?"];
  return letters.join("").toUpperCase();
};

/** A person's picture, or their initials when there is none or it fails to load. */
export default function Avatar({ name, email, image, className = "size-8 text-xs" }: { name?: string | null; email?: string | null; image?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-teal-600 font-semibold text-white ${className}`}>
      {image && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" />
      ) : (
        initials(name, email)
      )}
    </span>
  );
}
