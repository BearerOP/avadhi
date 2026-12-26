"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, CornerDownLeft, LogOut, Plus, Search, UsersRound } from "lucide-react";
import { hostOf } from "../../lib/format";
import { useOrg, useOrgPath } from "../../lib/org";
import { groupByProject } from "../../lib/types";
import { logOut, switchAccount } from "../../lib/sign-out";
import { useOverview } from "../../lib/use-data";
import Logo from "../layout/Logo";
import { NAV } from "../layout/nav-links";
import { sectionsFor } from "../org/sections";
import { StatusDot } from "../uptime/Status";

interface Entry {
  id: string;
  group: string;
  label: string;
  hint?: string;
  /** The keys that go there without this menu. */
  keys?: string[];
  /** What Enter does, said at the foot. */
  verb: string;
  /** Also found by these words. */
  words?: string;
  icon: React.ReactNode;
  href?: string;
  run?: () => void;
}

/** Makes the panel grow out of the search button, wherever that is on this screen. */
function setOrigin(panel: HTMLElement) {
  panel.style.transformOrigin = "";
  const button = [...document.querySelectorAll("[data-search]")].map((element) => element.getBoundingClientRect()).find((box) => box.width > 0);
  // In the settings there is no such button: it grows from its own top.
  if (!button) return void (panel.style.transformOrigin = "50% 0%");
  // Scaled around its middle, so the middle is where it will be; its edges are not yet.
  const now = panel.getBoundingClientRect();
  const left = now.left + (now.width - panel.offsetWidth) / 2;
  const top = now.top + (now.height - panel.offsetHeight) / 2;
  panel.style.transformOrigin = `${button.left + button.width / 2 - left}px ${button.top + button.height / 2 - top}px`;
}

/**
 * Goes anywhere by typing. It grows out of the search button and back into
 * it, quickly: it is opened many times a day, and takes keys from the start.
 */
export default function CommandMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  // Each opening starts afresh. The last one stays in place while the panel leaves.
  const [visit, setVisit] = useState({ open: false, count: 0 });
  if (visit.open !== open) setVisit({ open, count: visit.count + (open ? 1 : 0) });

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (open && !panel.open) {
      panel.showModal();
      setOrigin(panel);
      panel.querySelector("input")?.focus();
    }
    if (!open && panel.open) panel.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-label="Search"
      onClose={onClose}
      // Selecting text by dragging out of the field is not a click on the backdrop.
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === dialog.current;
      }}
      onClick={(event) => {
        if (event.target !== dialog.current || !pressedBackdrop.current) return;
        // The panel has a rim of its own, which is not the backdrop either.
        const box = dialog.current.getBoundingClientRect();
        const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
        if (!inside) onClose();
      }}
      className="av-command mx-auto mt-[12dvh] w-[calc(100vw-2rem)] max-w-xl overflow-clip rounded-3xl border border-foreground/15 bg-[color-mix(in_oklab,var(--foreground)_7%,var(--surface))] p-1 text-foreground shadow-2xl shadow-black/20"
    >
      {visit.count > 0 && <Results key={visit.count} onClose={onClose} />}
    </dialog>
  );
}

function Results({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const path = useOrgPath();
  const org = useOrg();
  const { data } = useOverview();
  const id = useId();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  // Whether there is more below: the last row then fades out.
  const [more, setMore] = useState(false);
  const measure = () => list.current && setMore(list.current.scrollTop + list.current.clientHeight < list.current.scrollHeight - 4);

  const entries: Entry[] = [
    ...(data ? groupByProject(data) : []).flatMap((group) =>
      group.services.map((service) => ({
        id: service.id,
        group: "Monitors",
        label: group.single ? service.name : `${group.project.name} · ${service.name}`,
        hint: hostOf(service.url),
        verb: "Open monitor",
        icon: <StatusDot state={service.status} />,
        href: path(`/m/${service.id}`),
      }))
    ),
    ...NAV.map((link) => ({ id: link.label, group: "Menu", label: link.label, keys: ["G", link.key.toUpperCase()], verb: "Go to page", icon: <link.icon />, href: path(link.path) })),
    ...(data?.teams.some((team) => team.canOperate) ? [{ id: "new", group: "Actions", label: "New monitor", keys: ["C"], verb: "Add a monitor", words: "add create", icon: <Plus />, href: path("/new") }] : []),
    ...sectionsFor(org)
      .slice(1)
      .map((section) => ({ id: `s-${section.key}`, group: "Settings", label: section.label, words: "settings", verb: "Open settings", icon: <section.icon />, href: path(`/settings/${section.key}`) })),
    ...(org?.teams ?? []).map((team) => ({ id: `t-${team.id}`, group: "Settings", label: `${team.name} team`, words: "settings alerts escalation channels", verb: "Open settings", icon: <UsersRound />, href: path(`/settings/teams/${team.id}`) })),
    { id: "switch-account", group: "Account", label: "Switch account", words: "account user sign in", verb: "Switch account", icon: <ArrowLeftRight />, run: () => void switchAccount() },
    { id: "log-out", group: "Account", label: "Log out", words: "account logout sign out", verb: "Log out", icon: <LogOut />, run: () => void logOut() },
  ];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  // Before anything is typed, the pages come first and the list stays short.
  const found = words.length
    ? entries.filter((entry) => words.every((word) => `${entry.label} ${entry.hint ?? ""} ${entry.words ?? ""}`.toLowerCase().includes(word)))
    : [...entries.filter((entry) => entry.group === "Menu" || entry.group === "Actions"), ...entries.filter((entry) => entry.group === "Monitors").slice(0, 6)];
  const active = Math.min(at, found.length - 1);
  useEffect(() => void measure(), [found.length]);
  // The panel is shown only after this has rendered, and the list has no height until then.
  useEffect(() => {
    const watcher = new ResizeObserver(() => measure());
    watcher.observe(list.current!);
    return () => watcher.disconnect();
  }, []);

  const go = (entry: Entry | undefined) => {
    if (!entry) return;
    onClose();
    if (entry.href) router.push(entry.href);
    entry.run?.();
  };
  const move = (to: number) => {
    setAt(to);
    // The first one brings its heading along.
    if (to === 0) return void list.current?.scrollTo(0, 0);
    list.current?.querySelectorAll('[role="option"]')[to]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <>
      <div className="flex items-center gap-3 px-4">
        <Search className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={found[active] ? `${id}-${active}` : undefined}
          aria-label="Search monitors, pages and settings"
          placeholder="Type a command or search…"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
            list.current?.scrollTo(0, 0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (found.length) move((active + (event.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              go(found[active]);
            }
          }}
          className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-foreground/65"
        />
      </div>
      <div className="overflow-clip rounded-[1.1875rem] border border-border bg-surface">
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          aria-label="Results"
          onScroll={measure}
          className={`h-[min(24rem,55dvh)] overflow-y-auto overscroll-contain scroll-pb-14 scroll-pt-2 p-2 [scrollbar-width:none] ${more ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-3.5rem),transparent)]" : ""}`}
        >
          {found.length === 0 && (
            <li role="presentation" className="break-words px-3 py-10 text-center text-sm text-muted-foreground">
              Nothing matches “{text.trim()}”.
            </li>
          )}
          {found.map((entry, index) => (
            <li key={entry.id} role="presentation">
              {entry.group !== found[index - 1]?.group && <p className={`px-3 pb-2 text-xs font-medium text-muted-foreground ${index === 0 ? "pt-2" : "pt-4"}`}>{entry.group}</p>}
              <div
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === active}
                // Moving, not entering: a list scrolled by keys under a still pointer keeps its place.
                onPointerMove={() => index !== active && setAt(index)}
                onClick={() => go(entry)}
                className="flex h-11 cursor-pointer select-none items-center gap-3 rounded-xl px-3 text-[15px] aria-selected:bg-foreground/[0.07]"
              >
                <span className="grid size-4 shrink-0 place-items-center text-muted-foreground [&_svg]:size-4" aria-hidden="true">
                  {entry.icon}
                </span>
                <span className="min-w-0 flex-1 truncate" title={entry.label}>
                  {entry.label}
                </span>
                {entry.hint && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{entry.hint}</span>}
                {entry.keys && (
                  <span className="flex gap-2.5 font-mono text-xs text-muted-foreground max-md:hidden" aria-hidden="true">
                    {entry.keys.map((key) => (
                      <span key={key}>{key}</span>
                    ))}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
      {/* What Enter does. The options say so themselves, so this is for the eye only. */}
      <div aria-hidden="true" className="flex items-center justify-between gap-4 py-1.5 pl-4 pr-4 md:pr-2">
        <Logo className="size-5" />
        <span className="flex h-7 items-center gap-3 text-sm font-medium">
          {found[active]?.verb ?? "No results"}
          {found[active] && (
            <kbd className="grid h-7 w-8 place-items-center rounded-lg bg-foreground/[0.08] text-muted-foreground max-md:hidden">
              <CornerDownLeft className="size-4" />
            </kbd>
          )}
        </span>
      </div>
    </>
  );
}
