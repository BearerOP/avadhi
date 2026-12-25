"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";

export interface RulerItem {
  key: string;
  name: string;
  current: boolean;
  onSelect: () => void;
}

interface Props {
  title: string;
  items: RulerItem[];
}

/**
 * An index pinned to the right edge of the screen: every item is a tick, and the
 * current one is the long tick. Folded, it is only the ticks. Hovering it or
 * moving focus into it unfolds the panel with the names. The ticks stay where
 * they are in both states.
 *
 * Shown on wide screens only, where the gutter beside the page has room.
 */
export default function RulerNav({ title, items }: Props) {
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);
  const open = pointer || focus;
  const leave = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(leave.current), []);

  return (
    <nav
      aria-label={title}
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        window.clearTimeout(leave.current);
        setPointer(true);
      }}
      onPointerLeave={() => {
        window.clearTimeout(leave.current);
        leave.current = window.setTimeout(() => setPointer(false), 160);
      }}
      onFocus={() => setFocus(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocus(false);
      }}
      className={`fixed top-1/2 z-30 hidden w-48 -translate-y-1/2 min-[1440px]:block right-5 ${
        open ? "" : "pointer-events-none"
      }`}
    >
      {/* The panel grows out of the edge the ruler sits on. */}
      <motion.div
        aria-hidden="true"
        initial={false}
        animate={open ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.94 }}
        transition={{ duration: open ? 0.2 : 0.15, ease: [0.22, 1, 0.36, 1] }}
        style={{ transformOrigin: "100% 50%" }}
        className="absolute inset-0 rounded-2xl border border-border bg-surface shadow-lg shadow-black/5 dark:shadow-black/40"
      />
      {/* While folded, only the strip of ticks takes the pointer. */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 right-0 w-14 ${open ? "pointer-events-none" : "pointer-events-auto"}`}
      />

      <div className="relative p-1.5">
        <div
          className={`flex h-8 flex-row-reverse items-center gap-2 px-2.5 transition-opacity duration-200 ease-out ${
            open ? "opacity-100" : "opacity-0"
          }`}
        >
          <span className="flex-1 text-right text-xs font-medium text-foreground">{title}</span>
          <span className="font-mono text-[11px] text-muted-foreground">{String(items.length).padStart(2, "0")}</span>
        </div>

        <ul className="max-h-[60vh] overflow-y-auto overscroll-contain py-1 [scrollbar-width:none]">
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={item.onSelect}
                aria-current={item.current ? "true" : undefined}
                className={`group/tick relative flex h-8 w-full flex-row-reverse items-center px-2.5 text-right text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50 ${item.current ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {/* The tick grows by transform only, so nothing reflows. */}
                <span
                  aria-hidden="true"
                  className={`h-px w-8 shrink-0 origin-right transition-[transform,background-color] duration-200 ease-out ${
                    item.current
                      ? "scale-x-100 bg-foreground"
                      : "scale-x-50 bg-muted-foreground/50 group-hover/tick:scale-x-75 group-hover/tick:bg-muted-foreground"
                  }`}
                />
                <span
                  title={item.name}
                  className={`mr-2.5 min-w-0 truncate transition-[opacity,transform] ease-out motion-reduce:transition-none ${open ? "translate-x-0 opacity-100 duration-200" : "translate-x-2 opacity-0 duration-100"}`}
                >
                  {item.name}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
