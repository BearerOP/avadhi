"use client";

import { useEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";
import { clearSavedData } from "../../lib/data-cache";

interface Props {
  name?: string | null;
  email?: string | null;
  image?: string | null;
}

const initials = (name?: string | null, email?: string | null) => {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? [words[0], words[words.length - 1]].map((word) => Array.from(word ?? "")[0] ?? "")
      : [Array.from(words[0] ?? email ?? "?")[0] ?? "?"];
  return letters.join("").toUpperCase();
};

export default function UserMenu({ name, email, image }: Props) {
  const [open, setOpen] = useState(false);
  const [brokenImage, setBrokenImage] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account"
        className="grid size-8 place-items-center overflow-hidden rounded-full bg-teal-600 text-xs font-semibold text-white outline-none ring-offset-2 ring-offset-[var(--page)] transition-[scale,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-brand/60 active:scale-95"
      >
        {image && !brokenImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBrokenImage(true)}
            className="size-full object-cover"
          />
        ) : (
          initials(name, email)
        )}
      </button>

      <div
        role="menu"
        data-open={open}
        className="invisible absolute right-0 top-[calc(100%+8px)] z-50 w-60 origin-top-right scale-[0.97] rounded-xl border border-border bg-surface p-1.5 opacity-0 shadow-lg shadow-black/5 transition-[opacity,scale,visibility] duration-150 ease-out data-[open=true]:visible data-[open=true]:scale-100 data-[open=true]:opacity-100 dark:shadow-black/40"
      >
        <div className="px-2.5 pb-2 pt-1.5">
          <p className="truncate text-sm font-medium text-foreground" title={name ?? undefined}>
            {name || "Signed in"}
          </p>
          {email && (
            <p className="truncate text-xs text-muted-foreground" title={email}>
              {email}
            </p>
          )}
        </div>
        <div className="mx-1 mb-1 h-px bg-border" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            clearSavedData();
            signOut({ callbackUrl: "/" });
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-foreground outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5"
        >
          <LogOut className="size-4 text-muted-foreground" />
          Sign out
        </button>
      </div>
    </div>
  );
}
