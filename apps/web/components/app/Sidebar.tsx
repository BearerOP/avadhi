"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ChevronDown, ChevronLeft, ChevronsUpDown, Search, SquarePen, type LucideIcon } from "lucide-react";
import { useOpenIncidents, useOverview } from "../../lib/use-data";
import { useOrg, useOrgPath } from "../../lib/org";
import { groupByProject, type ProjectGroup } from "../../lib/types";
import { NAV } from "../layout/nav-links";
import ThemeToggle from "../layout/ThemeToggle";
import UserMenu from "../layout/UserMenu";
import { sectionsFor } from "../org/sections";
import Avatar from "../ui/Avatar";
import Tooltip from "../ui/Tooltip";
import { StatusDot } from "../uptime/Status";
import WorkspaceMenu, { Monogram } from "./WorkspaceMenu";

const ITEM =
  "relative flex h-8 items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium text-foreground/75 outline-none transition-colors duration-100 hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 aria-[current=page]:bg-foreground/[0.08] aria-[current=page]:text-foreground";
// The settings wait at the foot, above the profile. On a phone they are in the bar with the rest.
const SETTINGS = NAV.find((link) => link.path.startsWith("/settings"))!;
const PAGES = NAV.filter((link) => link !== SETTINGS);
const HEADING = "px-2 text-xs font-medium text-muted-foreground";
export const ICON_BUTTON =
  "relative grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 after:absolute after:-inset-1 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 active:scale-[0.96] [&_svg]:size-4";

function Item({ href, icon: Icon, current, children, end }: { href: string; icon: LucideIcon; current: boolean; children: React.ReactNode; end?: React.ReactNode }) {
  return (
    <li>
      {/* The pages hold no data of their own, so they are fetched ahead and open at once. */}
      <Link href={href} prefetch aria-current={current ? "page" : undefined} className={ITEM}>
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {end}
      </Link>
    </li>
  );
}

/** The left column on wide screens. In the settings it lists the settings instead. */
export default function Sidebar({ onSearch }: { onSearch: () => void }) {
  const path = useOrgPath();
  const pathname = usePathname();
  const { data: session } = useSession();
  const rest = pathname.slice(path().length);
  const mayAdd = useOverview().data?.teams.some((team) => team.canOperate) ?? false;
  const settings = rest.startsWith("/settings");

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-61 flex-col bg-[var(--ground)] md:flex">
      <div className="flex h-14 shrink-0 items-center gap-0.5 pl-2.5 pr-2 pt-1">
        {settings ? (
          <Link href={path()} prefetch className={`${ITEM} h-9 pr-3`}>
            <ChevronLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            Back to app
          </Link>
        ) : (
          <>
            <div className="flex min-w-0 flex-1">
              <WorkspaceMenu />
            </div>
            <Tooltip label="Search" keys={["Mod", "K"]}>
              <button type="button" data-search className={ICON_BUTTON} aria-label="Search" aria-keyshortcuts="Meta+K Control+K" onClick={onSearch}>
                <Search />
              </button>
            </Tooltip>
            {mayAdd && (
              <Tooltip label="New monitor" keys={["C"]}>
                <Link href={path("/new")} prefetch className={ICON_BUTTON} aria-label="New monitor" aria-keyshortcuts="C">
                  <SquarePen />
                </Link>
              </Tooltip>
            )}
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-6 pt-1 [mask-image:linear-gradient(to_bottom,black_calc(100%-1.5rem),transparent)] [scrollbar-width:none]">
        {settings ? <SettingsNav rest={rest} /> : <AppNav rest={rest} />}
      </div>

      {!settings && (
        <nav aria-label="Settings" className="shrink-0 px-2.5 pb-1.5">
          <ul>
            <Item href={path(SETTINGS.path)} icon={SETTINGS.icon} current={false}>
              {SETTINGS.label}
            </Item>
          </ul>
        </nav>
      )}

      <div className="flex h-13 shrink-0 items-center gap-1 pb-2 pl-2.5 pr-2">
        {session?.user && (
          <UserMenu
            align="start"
            name={session.user.name}
            email={session.user.email}
            className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left text-[13px] text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 aria-expanded:bg-foreground/[0.06] aria-expanded:text-foreground"
          >
            <Avatar name={session.user.name} email={session.user.email} image={session.user.image} className="size-6 text-[10px]" />
            <span className="min-w-0 flex-1 truncate">{session.user.name || session.user.email}</span>
            <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden="true" />
          </UserMenu>
        )}
        <ThemeToggle className="ml-auto" />
      </div>
    </aside>
  );
}

function AppNav({ rest }: { rest: string }) {
  const path = useOrgPath();
  const { data } = useOverview();
  const open = useOpenIncidents().length;
  const [folded, fold] = useFolded();
  const groups = data ? groupByProject(data) : [];
  const filtered = useSearchParams().get("project");
  const monitor = rest.match(/^\/m\/([^/]+)/)?.[1];

  const teams = data?.teams.map((team) => ({ ...team, groups: groups.filter((group) => group.project.teamId === team.id) })) ?? [];
  const isCurrent = (group: ProjectGroup) => (monitor ? group.services.some((service) => service.id === monitor) : rest === "" && filtered === group.project.id);
  const inProject = groups.some(isCurrent);

  return (
    <nav aria-label="Main">
      <ul className="space-y-px">
        {PAGES.map((link) => (
          <Item
            key={link.label}
            href={path(link.path)}
            icon={link.icon}
            // One entry is lit: the project, when the page is about one.
            current={link.owns(rest) && !(link.path === "" && inProject)}
            end={
              link.path === "/incidents" && open > 0 ? (
                <span className="rounded-md bg-red-500/15 px-1.5 text-[11px] font-semibold leading-5 tabular-nums text-red-600 dark:text-red-400" aria-label={`${open} open`}>
                  {open}
                </span>
              ) : null
            }
          >
            {link.label}
          </Item>
        ))}
      </ul>

      {teams.length > 0 && <h2 className={`${HEADING} mb-1.5 mt-6`}>Teams</h2>}
      {teams.map((team) => {
        const shut = folded.includes(team.id);
        const listed = team.groups.length > 0;
        return (
          <div key={team.id} className="mb-1">
            <button type="button" aria-expanded={listed ? !shut : undefined} disabled={!listed} onClick={() => fold(team.id)} className={`${ITEM} w-full text-left disabled:cursor-default disabled:hover:bg-transparent`}>
              <Monogram name={team.name} className="size-4! rounded-[5px]! bg-foreground/15! text-[9px]! text-foreground!" />
              <span className="truncate" title={team.name}>
                {team.name}
              </span>
              {listed && <ChevronDown className={`size-3 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${shut ? "-rotate-90" : ""}`} aria-hidden="true" />}
            </button>
            <div className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${shut ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`} inert={shut}>
              {/* The margin is for focus rings. Folded, it would show the edge of a lit first entry. */}
              <ul className={`min-h-0 space-y-px overflow-clip ${shut ? "" : "[overflow-clip-margin:2px]"}`}>
                {team.groups.map((group) => {
                  const down = group.services.some((service) => service.status === "down");
                  const state = down ? "down" : group.services.some((service) => service.status === "up") ? "up" : group.services.every((service) => service.status === "paused") ? "paused" : "pending";
                  return (
                    <li key={group.project.id}>
                      <Link
                        href={path(group.single ? `/m/${group.services[0]!.id}` : `?project=${group.project.id}`)}
                        aria-current={isCurrent(group) ? "page" : undefined}
                        className={`${ITEM} pl-[1.875rem]`}
                      >
                        <StatusDot state={state} />
                        <span className="min-w-0 flex-1 truncate" title={group.project.name}>
                          {group.project.name}
                        </span>
                        {!group.single && <span className="text-xs font-normal tabular-nums text-muted-foreground">{group.services.length}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function SettingsNav({ rest }: { rest: string }) {
  const path = useOrgPath();
  const org = useOrg();
  const [overview, ...others] = sectionsFor(org);
  const at = (key: string) => rest === `/settings/${key}`;
  return (
    <nav aria-label="Settings">
      <ul>
        <Item href={path("/settings/overview")} icon={overview!.icon} current={at("overview")}>
          Overview
        </Item>
      </ul>
      <h2 className={`${HEADING} mb-1.5 mt-6`}>Organization</h2>
      <ul className="space-y-px">
        {others.map((section) => (
          <Item key={section.key} href={path(`/settings/${section.key}`)} icon={section.icon} current={at(section.key)}>
            {section.label}
          </Item>
        ))}
      </ul>
      {org && org.teams.length > 0 && (
        <>
          <h2 className={`${HEADING} mb-1.5 mt-6`}>Teams</h2>
          <ul className="space-y-px">
            {org.teams.map((team) => (
              <li key={team.id}>
                <Link href={path(`/settings/teams/${team.id}`)} aria-current={at(`teams/${team.id}`) ? "page" : undefined} className={ITEM}>
                  <Monogram name={team.name} className="size-4! rounded-[5px]! bg-foreground/15! text-[9px]! text-foreground!" />
                  <span className="truncate" title={team.name}>
                    {team.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </nav>
  );
}

const FOLDED = "avadhi:folded-teams";
const noop = () => () => {};

/** The teams folded away in the sidebar, remembered on this device. */
function useFolded() {
  const saved = useSyncExternalStore(
    noop,
    () => window.localStorage.getItem(FOLDED) ?? "",
    () => ""
  );
  const [chosen, setChosen] = useState<string[] | null>(null);
  const folded = chosen ?? saved.split(",").filter(Boolean);
  const toggle = useCallback(
    (id: string) => {
      const next = folded.includes(id) ? folded.filter((entry) => entry !== id) : [...folded, id];
      setChosen(next);
      try {
        window.localStorage.setItem(FOLDED, next.join(","));
      } catch {
        // Not remembered, but it still works for this visit.
      }
    },
    [folded]
  );
  return [folded, toggle] as const;
}
