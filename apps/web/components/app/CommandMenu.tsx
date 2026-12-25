"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, UsersRound } from "lucide-react";
import { hostOf } from "../../lib/format";
import { useOrg, useOrgPath } from "../../lib/org";
import { groupByProject } from "../../lib/types";
import { useOverview } from "../../lib/use-data";
import { NAV } from "../layout/nav-links";
import { sectionsFor } from "../org/sections";
import { StatusDot } from "../uptime/Status";

interface Entry {
  id: string;
  group: string;
  label: string;
  hint?: string;
  /** Also found by these words. */
  words?: string;
  icon: React.ReactNode;
  href: string;
}

/**
 * Goes anywhere by typing. It is opened many times a day and from the
 * keyboard, so it appears and leaves without any motion.
 */
export default function CommandMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) dialog.current.close();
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
      onClick={(event) => event.target === dialog.current && pressedBackdrop.current && onClose()}
      className="mx-auto mt-[12dvh] w-[calc(100vw-2rem)] max-w-xl overflow-clip rounded-2xl border border-border bg-surface p-0 text-foreground shadow-2xl shadow-black/30 backdrop:bg-black/40"
    >
      {open && <Results onClose={onClose} />}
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

  const entries: Entry[] = [
    ...(data ? groupByProject(data) : []).flatMap((group) =>
      group.services.map((service) => ({
        id: service.id,
        group: "Monitors",
        label: group.single ? service.name : `${group.project.name} · ${service.name}`,
        hint: hostOf(service.url),
        icon: <StatusDot state={service.status} />,
        href: path(`/m/${service.id}`),
      }))
    ),
    ...NAV.map((link) => ({ id: link.label, group: "Go to", label: link.label, hint: `G then ${link.key.toUpperCase()}`, icon: <link.icon />, href: path(link.path) })),
    ...(data?.teams.some((team) => team.canOperate) ? [{ id: "new", group: "Actions", label: "New monitor", hint: "C", words: "add create", icon: <Plus />, href: path("/new") }] : []),
    ...sectionsFor(org)
      .slice(1)
      .map((section) => ({ id: `s-${section.key}`, group: "Settings", label: section.label, words: "settings", icon: <section.icon />, href: path(`/settings/${section.key}`) })),
    ...(org?.teams ?? []).map((team) => ({ id: `t-${team.id}`, group: "Settings", label: `${team.name} team`, words: "settings alerts escalation channels", icon: <UsersRound />, href: path(`/settings/teams/${team.id}`) })),
  ];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  // Before anything is typed, the pages come first and the list stays short.
  const found = words.length
    ? entries.filter((entry) => words.every((word) => `${entry.label} ${entry.hint ?? ""} ${entry.words ?? ""}`.toLowerCase().includes(word)))
    : [...entries.filter((entry) => entry.group === "Go to" || entry.group === "Actions"), ...entries.filter((entry) => entry.group === "Monitors").slice(0, 6)];
  const active = Math.min(at, found.length - 1);

  const go = (entry: Entry | undefined) => {
    if (!entry) return;
    onClose();
    router.push(entry.href);
  };
  const move = (to: number) => {
    setAt(to);
    list.current?.querySelectorAll('[role="option"]')[to]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <>
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={found[active] ? `${id}-${active}` : undefined}
          aria-label="Search monitors, pages and settings"
          placeholder="Search monitors, pages and settings"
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
          className="h-13 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-[15px]"
        />
      </div>
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Results" className="h-[min(22rem,60dvh)] overflow-y-auto overscroll-contain p-1.5">
        {found.length === 0 && (
          <li role="presentation" className="px-3 py-10 text-center text-sm text-muted-foreground">
            Nothing found.
          </li>
        )}
        {found.map((entry, index) => (
          <li key={entry.id} role="presentation">
            {entry.group !== found[index - 1]?.group && <p className="px-2.5 pb-1 pt-2.5 text-xs font-medium text-muted-foreground">{entry.group}</p>}
            <div
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              // Moving, not entering: a list scrolled by keys under a still pointer keeps its place.
              onPointerMove={() => index !== active && setAt(index)}
              onClick={() => go(entry)}
              className="flex h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm aria-selected:bg-foreground/[0.07]"
            >
              <span className="grid size-4 shrink-0 place-items-center text-muted-foreground [&_svg]:size-4" aria-hidden="true">
                {entry.icon}
              </span>
              <span className="min-w-0 flex-1 truncate" title={entry.label}>
                {entry.label}
              </span>
              {entry.hint && <span className={`max-w-[45%] truncate text-xs text-muted-foreground ${entry.group === "Monitors" ? "" : "max-md:hidden"}`}>{entry.hint}</span>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
