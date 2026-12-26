"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const GAP = 6;
const EDGE = 8;
/** How long the pointer rests before it shows, and how long after one the next shows at once. */
const REST = 350;
const WARM = 300;
let lastHidden = 0;

interface Props {
  label: string;
  /** The keys that do the same. "Mod" is ⌘ on a Mac and Ctrl elsewhere. */
  keys?: string[];
  children: React.ReactNode;
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Names an icon button under the pointer, or when it is reached with Tab. It
 * only repeats what the button says of itself (aria-label, aria-keyshortcuts),
 * so it is kept from screen readers. As a native popover nothing can clip it.
 */
export default function Tooltip({ label, keys = [], children }: Props) {
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const waiting = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);

  const show = () => {
    const box = anchor.current?.firstElementChild?.getBoundingClientRect();
    const pop = tip.current;
    if (!box || !pop || pop.matches(":popover-open")) return;
    for (const key of pop.querySelectorAll("[data-mod]")) key.textContent = isMac() ? "⌘" : "Ctrl";
    pop.dataset.warm = String(Date.now() - lastHidden < WARM);
    // Shown first: hidden it has no size to be placed by. Both come before the next paint.
    pop.showPopover();
    const middle = box.left + box.width / 2;
    const left = Math.max(EDGE, Math.min(middle - pop.offsetWidth / 2, document.documentElement.clientWidth - pop.offsetWidth - EDGE));
    const below = box.bottom + GAP + pop.offsetHeight + EDGE <= window.innerHeight;
    pop.style.left = `${left}px`;
    pop.style.top = `${below ? box.bottom + GAP : box.top - GAP - pop.offsetHeight}px`;
    pop.style.transformOrigin = `${middle - left}px ${below ? "0%" : "100%"}`;
    setOpen(true);
  };
  const hide = useCallback(() => {
    window.clearTimeout(waiting.current);
    if (!tip.current?.matches(":popover-open")) return;
    tip.current.hidePopover();
    lastHidden = Date.now();
    setOpen(false);
  }, []);

  useEffect(() => () => window.clearTimeout(waiting.current), []);
  // It is fixed to the window, so it leaves when its button may move. Any key puts it away too.
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("keydown", hide, true);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("keydown", hide, true);
    };
  }, [open, hide]);

  return (
    <span
      ref={anchor}
      className="contents"
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        window.clearTimeout(waiting.current);
        waiting.current = window.setTimeout(show, Date.now() - lastHidden < WARM ? 0 : REST);
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      // Not on focus: a dialog that closes gives that back, and nobody asked for the name then.
      onKeyUp={(event) => event.key === "Tab" && show()}
      onBlur={hide}
    >
      {children}
      <span ref={tip} popover="manual" aria-hidden="true" className="av-tooltip">
        <span className="flex items-center gap-2 whitespace-nowrap">
          {label}
          {keys.length > 0 && (
            <span className="flex gap-0.5">
              {keys.map((key) => (
                <kbd key={key} data-mod={key === "Mod" ? "" : undefined} className="grid h-4.5 min-w-4.5 place-items-center rounded-[5px] bg-foreground/[0.09] px-1 font-sans text-[11px] leading-none text-muted-foreground">
                  {key === "Mod" ? "⌘" : key}
                </kbd>
              ))}
            </span>
          )}
        </span>
      </span>
    </span>
  );
}
