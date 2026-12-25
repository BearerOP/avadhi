"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import useSWR, { type SWRConfiguration } from "swr";
import { api } from "./api";
import { clearSavedData, readEntry, rememberUser, rememberedUser, writeEntry } from "./data-cache";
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

/**
 * A GET that answers from the saved copy first and then from the network.
 * `data` is undefined only on a first visit, before anything has loaded.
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
    keepPreviousData: true,
    dedupingInterval: 5_000,
    focusThrottleInterval: 30_000,
    shouldRetryOnError: (error) => !(error?.status >= 400 && error?.status < 500),
    onSuccess: (data) => {
      if (path) writeEntry(userId, path, data);
    },
    ...config,
  });

  return { ...swr, userId };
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
  useApi<MonitorDetail>(`/website/${id}/summary?range=${range}`, { refreshInterval: (data) => nextLook(data && [data.service]) });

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
