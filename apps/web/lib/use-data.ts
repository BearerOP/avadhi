"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import useSWR, { useSWRConfig, type SWRConfiguration } from "swr";
import { api } from "./api";
import { clearSavedData, readEntry, rememberUser, rememberedUser, removeEntry, writeEntry } from "./data-cache";
import type { IncidentPage } from "./alerts";
import type { Overview, RangeKey, MonitorDetail, ServiceSummary, StatusPageDto } from "./types";

const noop = () => () => {};

/**
 * Who the data on screen belongs to. While the session is still being checked
 * this is the user who was signed in last time, so saved data can show and
 * requests can start straight away; the session then confirms or clears it.
 */
export function useUserId(): string | null {
  const { data: session, status } = useSession();
  const remembered = useSyncExternalStore(noop, rememberedUser, () => null);
  const userId = session?.user?.id ?? null;

  useEffect(() => {
    if (status === "authenticated" && userId) rememberUser(userId);
    if (status === "unauthenticated") clearSavedData();
  }, [status, userId]);

  if (status === "authenticated") return userId;
  if (status === "loading") return remembered;
  return null;
}

// Deleted, or no longer this person's to see.
const isGone = (error: { status?: number } | undefined) => error?.status === 403 || error?.status === 404;

/**
 * A GET that answers from the saved copy first and then from the network.
 * `data` is undefined on a first visit, before anything has loaded, and once
 * the API says that there is nothing to see: no older copy is shown then.
 *
 * Another path is another thing, so its predecessor's answer is not shown for
 * it. Pass `keepPreviousData` where only the view of one thing changes.
 */
export function useApi<T>(path: string | null, config: SWRConfiguration<T> = {}) {
  const userId = useUserId();
  const saved = useSyncExternalStore(
    noop,
    () => readEntry<T>(userId, path),
    () => undefined
  );

  const swr = useSWR<T>(userId && path ? [path, userId] : null, ([key]: [string, string]) => api<T>(key), {
    fallbackData: saved?.data,
    dedupingInterval: 5_000,
    focusThrottleInterval: 30_000,
    shouldRetryOnError: (error) => !(error?.status >= 400 && error?.status < 500),
    onSuccess: (data) => {
      if (path) writeEntry(userId, path, data);
    },
    onError: (error) => {
      if (path && isGone(error)) removeEntry(userId, path);
    },
    ...config,
  });

  return { ...swr, data: isGone(swr.error) ? undefined : swr.data, userId };
}

/**
 * Reads again everything that lists or shows monitors and incidents, after a
 * change to one. They go together: pausing or deleting a monitor closes its
 * incident. The settings are left out, as that would start the form over.
 */
export function useRefreshLists() {
  const { mutate } = useSWRConfig();
  return useCallback(() => mutate((key) => Array.isArray(key) && typeof key[0] === "string" && /^\/(incident|website)/.test(key[0]) && !key[0].endsWith("/settings")), [mutate]);
}

/**
 * A first page, newest first, that is read again and again, and the older rows
 * asked for after it. New rows push others off the first page; those stay.
 * `more` is null until older rows were added. Call `hold` before asking for
 * them, so a row pushed off meanwhile stays too.
 */
export function useOlder<T extends { id: string }>(page: T[] | undefined, at: (row: T) => string) {
  const [kept, setKept] = useState<{ page?: T[]; rows: T[]; more: boolean | null; held: boolean }>({ rows: [], more: null, held: false });
  if (page && page !== kept.page) {
    const ids = new Set(page.map((row) => row.id));
    const last = page.at(-1);
    // With no row in common there is a gap between the two, so it starts over.
    const joined = last && kept.held && kept.rows.some((row) => ids.has(row.id));
    setKept(joined ? { page, rows: [...page, ...kept.rows.filter((row) => !ids.has(row.id) && at(row) <= at(last))], more: kept.more, held: true } : { page, rows: page, more: null, held: false });
  }
  const hold = () => setKept((current) => ({ ...current, held: true }));
  const add = (older: T[], more: boolean) =>
    setKept((current) => {
      const ids = new Set(current.rows.map((row) => row.id));
      return { ...current, rows: [...current.rows, ...older.filter((row) => !ids.has(row.id))], more };
    });
  return { rows: kept.rows, more: kept.more, hold, add };
}

// A minute between refreshes is plenty, except while a first check or a second
// look is seconds away.
const nextLook = (services: ServiceSummary[] | undefined) => (services?.some((service) => service.status === "pending" || service.confirming) ? 4_000 : 60_000);

// The lists are those of the organization in the address.
const useOrgQuery = () => {
  const org = useParams<{ org?: string }>()?.org;
  return typeof org === "string" ? `?org=${encodeURIComponent(org)}` : null;
};

export function useOverview() {
  const query = useOrgQuery();
  return useApi<Overview>(query && `/website/overview${query}`, { refreshInterval: (data) => nextLook(data?.services) });
}

export const useServiceDetail = (id: string, range: RangeKey) =>
  useApi<MonitorDetail>(`/website/${id}/summary?range=${range}`, { keepPreviousData: true, refreshInterval: (data) => nextLook(data && [data.service]) });

export function useStatusPages() {
  const query = useOrgQuery();
  return useApi<StatusPageDto[]>(query && `/status-page${query}`);
}

/** The organization's incidents: the open ones, and the latest that are over. */
export function useIncidents(refreshInterval = 30_000) {
  const query = useOrgQuery();
  return useApi<IncidentPage>(query && `/incident${query}`, { refreshInterval });
}

export const useOpenIncidents = () => useIncidents().data?.open.filter((incident) => !incident.test) ?? [];

/** The current time, refreshed so "3 min ago" keeps counting. 0 until mounted. */
export function useNow(everyMs = 30_000) {
  return useSyncExternalStore(
    (notify) => {
      const timer = setInterval(notify, everyMs);
      return () => clearInterval(timer);
    },
    () => Math.floor(Date.now() / everyMs) * everyMs,
    () => 0
  );
}
