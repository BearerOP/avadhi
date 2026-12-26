"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { useOrgPath } from "../../lib/org";
import { OVERLAY } from "../../lib/utils";
import { useOpenIncidents, useOverview } from "../../lib/use-data";
import { NAV } from "../layout/nav-links";
import ThemeToggle from "../layout/ThemeToggle";
import CommandMenu from "./CommandMenu";
import Sidebar, { ICON_BUTTON } from "./Sidebar";
import WorkspaceMenu from "./WorkspaceMenu";

/**
 * The frame around an organization's pages: a sidebar on the ground colour and
 * the page as one inset panel.
 *
 * The window itself scrolls, not the panel. The panel's edge is a fixed frame
 * laid over the page, whose shadow paints the ground around it. That keeps the
 * browser's own scrolling: position on going back, find in page, the space bar.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const path = useOrgPath();
  const pathname = usePathname();
  const rest = pathname.slice(path().length);
  const [searching, setSearching] = useState(false);
  const stopSearching = useCallback(() => setSearching(false), []);
  const mayAdd = useOverview().data?.teams.some((team) => team.canOperate) ?? false;
  const open = useOpenIncidents().length;
  useShortcuts(setSearching, mayAdd);

  return (
    <div data-app-shell className="flex flex-1 flex-col">
      <Sidebar onSearch={() => setSearching(true)} />

      <header className="sticky top-0 z-30 flex h-13 items-center gap-1 border-b border-border bg-[color-mix(in_oklab,var(--ground)_88%,transparent)] px-2 backdrop-blur-xl md:hidden">
        <div className="flex min-w-0 flex-1">
          <WorkspaceMenu />
        </div>
        <ThemeToggle className="size-10!" />
        <button type="button" data-search className={`${ICON_BUTTON} size-10!`} aria-label="Search" onClick={() => setSearching(true)}>
          <Search />
        </button>
        {mayAdd && (
          <Link href={path("/new")} className={`${ICON_BUTTON} size-10!`} aria-label="New monitor">
            <Plus />
          </Link>
        )}
      </header>

      <div className="flex min-w-0 flex-1 flex-col md:pb-2 md:pl-61 md:pr-2 md:pt-2">{children}</div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-y-2 left-61 right-2 z-30 hidden rounded-xl border border-border shadow-[0_0_0_100px_var(--ground)] md:block" />

      {/* On a phone the pages sit within thumb's reach instead. */}
      <nav
        aria-label="Main"
        data-tab-bar
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-[color-mix(in_oklab,var(--ground)_88%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        <div className="mx-auto flex h-14 max-w-md">
          {NAV.map(({ icon: Icon, ...link }) => {
            const current = link.owns(rest);
            return (
              <Link
                key={link.label}
                href={path(link.path)}
                prefetch
                aria-current={current ? "page" : undefined}
                className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50 aria-[current=page]:text-brand-strong"
              >
                <span className="relative">
                  <Icon className="size-5" strokeWidth={current ? 2.25 : 1.75} aria-hidden="true" />
                  {link.path === "/incidents" && open > 0 && <span className="absolute -right-1 -top-0.5 size-2 rounded-full bg-down ring-2 ring-[var(--ground)]" aria-hidden="true" />}
                </span>
                <span className="truncate">{link.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <CommandMenu open={searching} onClose={stopSearching} />
    </div>
  );
}

/** ⌘K searches, C adds a monitor, and G then a letter goes to a page. */
function useShortcuts(setSearching: (update: (on: boolean) => boolean) => void, mayAdd: boolean) {
  const router = useRouter();
  const path = useOrgPath();
  const pressedG = useRef(0);
  const typed = useRef<{ field: Element; at: number } | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const field = (event.target as HTMLElement).closest("input, textarea, [contenteditable]");
      // Escape is meant to leave the field, so what follows it is not typing.
      if (field) typed.current = event.key === "Escape" ? null : { field, at: Date.now() };
      if (event.isComposing || event.repeat) return;
      const key = event.key.toLowerCase();
      if (key === "k" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
        // Another dialog keeps the keyboard to itself.
        if (document.querySelector("dialog[open]:not([aria-label='Search'])")) return;
        event.preventDefault();
        setSearching((on) => !on);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable], dialog, [popover]") || document.querySelector(OVERLAY)) return;
      // A field that goes away while someone types, as when what was typed is
      // added to a list or its dialog closes, leaves the next letters to the page. They are no shortcuts.
      const left = typed.current?.field;
      if (typed.current && left && (!left.isConnected || left.closest("dialog:not([open])")) && Date.now() - typed.current.at < 1_000) {
        typed.current.at = Date.now();
        return;
      }
      if (Date.now() - pressedG.current < 1_000) {
        pressedG.current = 0;
        const link = NAV.find((entry) => entry.key === key);
        if (link) router.push(path(link.path));
        return;
      }
      if (key === "g") pressedG.current = Date.now();
      if (key === "c" && mayAdd) router.push(path("/new"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}
