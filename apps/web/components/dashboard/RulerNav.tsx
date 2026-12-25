"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

export interface RulerItem {
  key: string;
  name: string;
  current: boolean;
  /** A small coloured dot before the name, as a Tailwind background class. */
  dot?: string;
  onSelect: () => void;
}

interface Props {
  side: "left" | "right";
  title: string;
  items: RulerItem[];
  /** Given, the panel gets a button that keeps it open, remembered here. */
  pinKey?: string;
}

const noop = () => () => {};

/**
 * An index pinned to one edge of the screen: every item is a tick, and the
 * current one is the long tick. Folded, it is only the ticks. Hovering it,
 * moving focus into it or pinning it unfolds the panel with the names. The
 * ticks stay where they are in both states.
 *
 * Shown on wide screens only, where the gutter beside the page has room.
 */
export default function RulerNav({ side, title, items, pinKey }: Props) {
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);
  const saved = useSyncExternalStore(
    noop,
    () => (pinKey ? window.localStorage.getItem(pinKey) === "1" : false),
    () => false
  );
  const [chosen, setChosen] = useState<boolean | null>(null);
  const pinned = chosen ?? saved;
  const open = pinned || pointer || focus;
  const left = side === "left";
  const leave = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(leave.current), []);

  const togglePin = () => {
    if (!pinKey) return;
    setChosen(!pinned);
    try {
      window.localStorage.setItem(pinKey, pinned ? "0" : "1");
    } catch {
      // Not remembered, but it still works for this visit.
    }
  };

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
      className={`fixed top-1/2 z-30 hidden w-48 -translate-y-1/2 min-[1440px]:block ${left ? "left-3" : "right-3"} ${
        open ? "" : "pointer-events-none"
      }`}
    >
      {/* The panel grows out of the edge the ruler sits on. */}
      <motion.div
        aria-hidden="true"
        initial={false}
        animate={open ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.94 }}
        transition={{ duration: open ? 0.2 : 0.15, ease: [0.22, 1, 0.36, 1] }}
        style={{ transformOrigin: left ? "0% 50%" : "100% 50%" }}
        className="absolute inset-0 rounded-2xl border border-border bg-surface shadow-lg shadow-black/5 dark:shadow-black/40"
      />
      {/* While folded, only the strip of ticks takes the pointer. */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 w-14 ${left ? "left-0" : "right-0"} ${open ? "pointer-events-none" : "pointer-events-auto"}`}
      />

      <div className="relative p-1.5">
        <div
          className={`flex h-8 items-center gap-2 px-2.5 transition-opacity duration-200 ease-out ${left ? "" : "flex-row-reverse"} ${
            open ? "opacity-100" : "opacity-0"
          }`}
        >
          <span className={`flex-1 text-xs font-medium text-foreground ${left ? "" : "text-right"}`}>{title}</span>
          <span className="font-mono text-[11px] text-muted-foreground">{String(items.length).padStart(2, "0")}</span>
          {pinKey && (
            <button
              type="button"
              onClick={togglePin}
              tabIndex={open ? 0 : -1}
              aria-pressed={pinned}
              aria-label={pinned ? `Let the ${title.toLowerCase()} index fold away` : `Keep the ${title.toLowerCase()} index open`}
              title={pinned ? "Fold away" : "Keep open"}
              className="-mr-1 grid size-7 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
            >
              {pinned ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
            </button>
          )}
        </div>

        <ul className="max-h-[60vh] overflow-y-auto overscroll-contain py-1 [scrollbar-width:none]">
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={item.onSelect}
                aria-current={item.current ? "true" : undefined}
                className={`group/tick relative flex h-8 w-full items-center px-2.5 text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50 ${
                  left ? "text-left" : "flex-row-reverse text-right"
                } ${item.current ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {/* The tick grows by transform only, so nothing reflows. */}
                <span
                  aria-hidden="true"
                  className={`h-px w-8 shrink-0 transition-[transform,background-color] duration-200 ease-out ${
                    left ? "origin-left" : "origin-right"
                  } ${
                    item.current
                      ? "scale-x-100 bg-foreground"
                      : "scale-x-50 bg-muted-foreground/50 group-hover/tick:scale-x-75 group-hover/tick:bg-muted-foreground"
                  }`}
                />
                <span
                  className={`flex min-w-0 items-center gap-2 transition-[opacity,transform] ease-out motion-reduce:transition-none ${
                    left ? "ml-2.5" : "mr-2.5 flex-row-reverse"
                  } ${open ? "translate-x-0 opacity-100 duration-200" : `opacity-0 duration-100 ${left ? "-translate-x-2" : "translate-x-2"}`}`}
                >
                  {item.dot && <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${item.dot}`} />}
                  <span className="truncate" title={item.name}>
                    {item.name}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
