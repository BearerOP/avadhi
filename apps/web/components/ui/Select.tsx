"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { inputClass } from "./styles";

interface Props<T extends string> {
  id?: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}

const GAP = 6;
const EDGE = 12;

/**
 * A select whose list grows out of its own field: below it when there is
 * room, above it when there is not, scaling from the edge it hangs on. The
 * list is a popover, so it sits above a dialog and closes on Escape or a
 * click outside without closing the dialog under it.
 */
export function Select<T extends string>({ id, value, options, onChange, className = "" }: Props<T>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);

  const place = useCallback(() => {
    const field = trigger.current?.getBoundingClientRect();
    const pop = list.current;
    if (!field || !pop) return;
    const below = window.innerHeight - field.bottom - GAP - EDGE;
    const above = field.top - GAP - EDGE;
    // Above only when the list does not fit below and there is more room up there.
    const up = below < Math.min(pop.scrollHeight, 220) && above > below;
    pop.dataset.side = up ? "top" : "bottom";
    pop.style.left = `${field.left}px`;
    pop.style.width = `${field.width}px`;
    pop.style.maxHeight = `${Math.max(120, Math.min(320, up ? above : below))}px`;
    pop.style.top = up ? "auto" : `${field.bottom + GAP}px`;
    pop.style.bottom = up ? `${window.innerHeight - field.top + GAP}px` : "auto";
  }, []);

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

  const items = () => Array.from(list.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? []);

  const show = () => {
    // Shown first: a hidden list has no height to place by. Both happen
    // before the next paint, so it is never seen in the wrong spot.
    list.current?.showPopover();
    place();
    (items().find((item) => item.getAttribute("aria-selected") === "true") ?? items()[0])?.focus({ preventScroll: true });
  };

  const choose = (next: T) => {
    onChange(next);
    list.current?.hidePopover();
    trigger.current?.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        // A click outside closes the list before the click arrives, so what
        // it was is noted on the way down: pressing the field again closes it.
        onPointerDown={() => (wasOpen.current = open)}
        onClick={() => {
          if (wasOpen.current) {
            wasOpen.current = false;
            list.current?.hidePopover();
          } else show();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            show();
          }
        }}
        className={`${inputClass} flex items-center justify-between gap-2 text-left ${className}`}
      >
        <span className="min-w-0 truncate">{current?.label ?? ""}</span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      <div
        ref={list}
        popover="auto"
        role="listbox"
        className="av-select"
        onToggle={(event) => setOpen((event as unknown as { newState: string }).newState === "open")}
        onKeyDown={(event) => {
          const all = items();
          const at = all.indexOf(document.activeElement as HTMLButtonElement);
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
            list.current?.hidePopover();
          }
        }}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={option.value === value}
            onClick={() => choose(option.value)}
            className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-foreground outline-none hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.08]"
          >
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {option.value === value && <Check className="size-4 shrink-0 text-brand" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </>
  );
}
