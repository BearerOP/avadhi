"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const GAP = 6;
const EDGE = 12;

/**
 * A list that hangs on its trigger: below it when there is room, above it
 * when there is not, scaling from the edge it hangs on (see .av-select in
 * globals.css). It is a native popover, so it sits above a dialog and closes
 * on Escape or a click outside without closing the dialog under it.
 *
 * `fit` makes it exactly as wide as the trigger; without it the list keeps
 * its own width and lines up with the trigger's `align` edge.
 */
export function usePopover<T extends HTMLElement>({ fit = false, align = "start" }: { fit?: boolean; align?: "start" | "end" } = {}) {
  const trigger = useRef<T>(null);
  const list = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const [open, setOpen] = useState(false);

  const place = useCallback(() => {
    const field = trigger.current?.getBoundingClientRect();
    const pop = list.current;
    if (!field || !pop) return;
    const below = window.innerHeight - field.bottom - GAP - EDGE;
    const above = field.top - GAP - EDGE;
    // Above only when the list does not fit below and there is more room up there.
    const up = below < Math.min(pop.scrollHeight, 220) && above > below;
    pop.dataset.side = up ? "top" : "bottom";
    pop.dataset.align = fit ? "center" : align;
    if (fit) {
      pop.style.left = `${field.left}px`;
      pop.style.width = `${field.width}px`;
    } else {
      const wanted = align === "end" ? field.right - pop.offsetWidth : field.left;
      pop.style.left = `${Math.max(EDGE, Math.min(wanted, document.documentElement.clientWidth - pop.offsetWidth - EDGE))}px`;
    }
    pop.style.maxHeight = `${Math.max(120, Math.min(360, up ? above : below))}px`;
    pop.style.top = up ? "auto" : `${field.bottom + GAP}px`;
    pop.style.bottom = up ? `${window.innerHeight - field.top + GAP}px` : "auto";
  }, [fit, align]);

  // The list is fixed to the window, so it closes when what it hangs on moves.
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && list.current?.contains(event.target)) return;
      list.current?.hidePopover();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const items = () => Array.from(list.current?.querySelectorAll<HTMLElement>("[data-item]:not(:disabled)") ?? []);

  const show = () => {
    // Shown first: a hidden list has no height to place by. Both happen
    // before the next paint, so it is never seen in the wrong spot.
    list.current?.showPopover();
    place();
    (items().find((item) => item.getAttribute("aria-selected") === "true") ?? items()[0])?.focus({ preventScroll: true });
  };
  const hide = () => list.current?.hidePopover();

  return {
    open,
    hide,
    triggerProps: {
      ref: trigger,
      "aria-expanded": open,
      // A click outside closes the list before the click arrives, so what it
      // was is noted on the way down: pressing the trigger again closes it.
      onPointerDown: () => (wasOpen.current = open),
      onClick: () => {
        if (wasOpen.current) {
          wasOpen.current = false;
          hide();
        } else show();
      },
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          show();
        }
      },
    },
    listProps: {
      ref: list,
      popover: "auto" as const,
      className: "av-select",
      onToggle: (event: unknown) => setOpen((event as { newState: string }).newState === "open"),
      onKeyDown: (event: React.KeyboardEvent) => {
        const all = items();
        const at = all.indexOf(document.activeElement as HTMLElement);
        const to =
          event.key === "ArrowDown" ? Math.min(all.length - 1, at + 1)
          : event.key === "ArrowUp" ? Math.max(0, at - 1)
          : event.key === "Home" ? 0
          : event.key === "End" ? all.length - 1
          : -1;
        if (to >= 0) {
          event.preventDefault();
          all[to]?.focus();
        } else if (event.key === "Tab") {
          hide();
        }
      },
    },
    /** Closes the list and gives the focus back to what opened it. */
    done: () => {
      hide();
      trigger.current?.focus();
    },
  };
}
