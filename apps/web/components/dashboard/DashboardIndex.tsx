"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useOverview } from "../../lib/use-data";
import { useOrgPath } from "../../lib/org";
import { groupByProject } from "../../lib/types";
import RulerNav from "./RulerNav";

const DOT = { up: "bg-up", down: "bg-down", pending: "bg-muted-foreground/50", paused: "bg-muted-foreground/50" } as const;

/** Every monitor, on the left edge: the open one is the long tick. */
export function ServiceIndex({ currentId }: { currentId?: string }) {
  const { data } = useOverview();
  const router = useRouter();
  const path = useOrgPath();
  const services = data?.services ?? [];
  if (services.length < 2) return null;

  return (
    <RulerNav
      side="left"
      title="Monitors"
      pinKey="avadhi:index-pinned"
      items={groupByProject(data!).flatMap((group) =>
        group.services.map((service) => ({ service, name: group.single ? service.name : `${group.project.name} · ${service.name}` }))
      ).map(({ service, name }) => ({
        key: service.id,
        name,
        current: service.id === currentId,
        dot: DOT[service.status],
        onSelect: () => router.push(path(`/m/${service.id}`)),
      }))}
    />
  );
}

/** How far below the top of the screen a section counts as reached. */
const REACHED = 110;

/**
 * "On this page", on the right edge. It reads the page as it is: every
 * section that has a heading with an id is an entry.
 */
export function PageOutline() {
  const [sections, setSections] = useState<{ id: string; name: string }[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    let frame = 0;

    const read = () => {
      const found = Array.from(main.querySelectorAll<HTMLElement>("section[data-outline]"));
      let current = 0;
      found.forEach((section, index) => {
        if (section.getBoundingClientRect().top <= REACHED) current = index;
      });
      // The last sections can be too short to ever reach the line.
      if (found.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = found.length - 1;
      }
      setActive(current);
      setSections((previous) => {
        const next = found.map((section) => ({ id: section.id, name: section.dataset.outline ?? "" }));
        return previous.length === next.length && previous.every((entry, index) => entry.id === next[index]?.id)
          ? previous
          : next;
      });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };

    read();
    const mutation = new MutationObserver(schedule);
    mutation.observe(main, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      mutation.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const jump = useCallback((id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: target.getBoundingClientRect().top + window.scrollY - REACHED + 24,
      behavior: still ? "instant" : "smooth",
    });
  }, []);

  if (sections.length < 2) return null;

  return (
    <RulerNav
      side="right"
      title="On this page"
      items={sections.map((section, index) => ({
        key: section.id,
        name: section.name,
        current: index === active,
        onSelect: () => jump(section.id),
      }))}
    />
  );
}
