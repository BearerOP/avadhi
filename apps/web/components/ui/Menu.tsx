"use client";

import Link from "next/link";
import { usePopover } from "./use-popover";

export interface MenuItem {
  /** Needed only when two items can have the same label. */
  key?: string;
  label: string;
  icon?: React.ReactNode;
  /** Shown at the end of the row, such as a role or a check mark. */
  end?: React.ReactNode;
  onSelect?: () => void;
  href?: string;
  danger?: boolean;
  current?: boolean;
  /** Draws a line above this item. */
  separated?: boolean;
}

interface Props {
  label: string;
  items: MenuItem[];
  align?: "start" | "end";
  className?: string;
  children: React.ReactNode;
}

const ROW =
  "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm outline-none hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.08] [&_svg]:size-4 [&_svg]:shrink-0";

/** A button that opens a list of actions, growing out of the button. */
export default function Menu({ label, items, align = "start", className = "", children }: Props) {
  const { triggerProps, listProps, done, hide } = usePopover<HTMLButtonElement>({ align });
  return (
    <>
      <button {...triggerProps} type="button" aria-haspopup="menu" aria-label={label} title={label} className={className}>
        {children}
      </button>
      <div {...listProps} role="menu" aria-label={label}>
        <div className="min-w-52 max-w-72">
          {items.map((item) => {
            const inner = (
              <>
                {item.icon && <span className={item.danger ? "" : "text-muted-foreground"}>{item.icon}</span>}
                <span className="min-w-0 flex-1 truncate" title={item.label}>{item.label}</span>
                {item.end && <span className="shrink-0 text-xs text-muted-foreground">{item.end}</span>}
              </>
            );
            const tone = item.danger ? "text-red-600 dark:text-red-400" : "text-foreground";
            return (
              <div key={item.key ?? item.label} role="none" className={item.separated ? "mt-1 border-t border-border pt-1" : ""}>
                {item.href ? (
                  <Link data-item role="menuitem" href={item.href} aria-current={item.current ? "true" : undefined} onClick={hide} className={`${ROW} ${tone}`}>
                    {inner}
                  </Link>
                ) : (
                  <button
                    data-item
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      done();
                      item.onSelect?.();
                    }}
                    className={`${ROW} ${tone}`}
                  >
                    {inner}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
