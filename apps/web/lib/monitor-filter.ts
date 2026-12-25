"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { hostOf } from "./format";
import { kindOf } from "./monitor";
import type { ProjectGroup, ServiceSummary } from "./types";

export type Show = "all" | "down" | "paused";

export interface MonitorFilter {
  q: string;
  show: Show;
  /** The name of a kind, or "" for every kind. */
  kind: string;
  /** A project's id, or "" for every project. */
  project: string;
}

const NONE: MonitorFilter = { q: "", show: "all", kind: "", project: "" };

const read = (query: URLSearchParams): MonitorFilter => {
  const show = query.get("show");
  return {
    q: query.get("q") ?? "",
    show: show === "down" || show === "paused" ? show : "all",
    kind: query.get("type") ?? "",
    project: query.get("project") ?? "",
  };
};

const write = (filter: MonitorFilter) => {
  const query = new URLSearchParams();
  if (filter.q) query.set("q", filter.q);
  if (filter.show !== "all") query.set("show", filter.show);
  if (filter.kind) query.set("type", filter.kind);
  if (filter.project) query.set("project", filter.project);
  return query.toString();
};

/**
 * What the list is narrowed to. It is also in the address, so coming back from
 * a monitor, or sending someone the link, shows the same list.
 */
export function useMonitorFilter() {
  const query = useSearchParams().toString();
  const pathname = usePathname();
  const [filter, setFilter] = useState(() => read(new URLSearchParams(query)));
  // An address that changes to something other than what was written here came
  // from a link, and is followed.
  const [seen, setSeen] = useState(query);
  const [written, setWritten] = useState(query);
  if (query !== seen) {
    setSeen(query);
    if (query !== written) {
      setWritten(query);
      setFilter(read(new URLSearchParams(query)));
    }
  }

  // The address follows a moment later: browsers limit how often it may change.
  useEffect(() => {
    const next = write(filter);
    if (next === written) return;
    const timer = setTimeout(() => {
      setWritten(next);
      window.history.replaceState(null, "", next ? `${pathname}?${next}` : pathname);
    }, 250);
    return () => clearTimeout(timer);
  }, [filter, written, pathname]);

  const change = useCallback((next: Partial<MonitorFilter>) => setFilter((current) => ({ ...current, ...next })), []);
  const clear = useCallback(() => setFilter(NONE), []);
  return { filter, change, clear, active: Boolean(filter.q.trim() || filter.show !== "all" || filter.kind || filter.project) };
}

/** Whether a monitor is in the narrowed list. Every word typed has to be found somewhere. */
export function matches(service: ServiceSummary, group: ProjectGroup, filter: MonitorFilter) {
  if (filter.show !== "all" && service.status !== filter.show) return false;
  if (filter.kind && kindOf(service.type) !== filter.kind) return false;
  if (filter.project && group.project.id !== filter.project) return false;
  const text = `${service.name} ${group.project.name} ${hostOf(service.url)} ${service.url}`.toLowerCase();
  return filter.q.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
