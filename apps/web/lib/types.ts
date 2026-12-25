// The shapes the API and the public status routes answer with. They are
// declared once, next to the queries that produce them (store/metrics); only
// the types are imported here, so no database code reaches the browser.
export type {
  CheckRow,
  DayBucket,
  Incident,
  OverallState,
  PublicIncident,
  PublicService,
  PublicStatusPage,
  RangeKey,
  SeriesPoint,
  ServiceDetail,
  ServiceState,
  ServiceSummary,
} from "store/metrics";

import type { ServiceSummary } from "store/metrics";

export interface ProjectDto {
  id: string;
  name: string;
  createdAt: string;
}

export interface Overview {
  generatedAt: string;
  /** Absent in a copy saved before projects existed. */
  projects?: ProjectDto[];
  services: ServiceSummary[];
}

export interface ProjectGroup {
  project: ProjectDto;
  services: ServiceSummary[];
  /** A project of one whose service carries its name is shown as a plain row. */
  single: boolean;
}

/** The services of an overview, gathered under their projects, oldest project first. */
export function groupByProject(overview: Overview): ProjectGroup[] {
  const groups = new Map<string, ProjectGroup>();
  for (const project of overview.projects ?? []) groups.set(project.id, { project, services: [], single: false });
  for (const service of overview.services) {
    const key = service.projectId ?? service.id;
    let group = groups.get(key);
    if (!group) {
      // A service without a known project stands as its own.
      group = { project: { id: key, name: service.name, createdAt: service.createdAt }, services: [], single: false };
      groups.set(key, group);
    }
    group.services.push(service);
  }
  return [...groups.values()]
    .filter((group) => group.services.length > 0)
    .map((group) => ({ ...group, single: group.services.length === 1 && group.services[0]!.name === group.project.name }));
}

export interface StatusPageDto {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  services: { websiteId: string; label: string | null }[];
}

export const RANGE_KEYS = ["24h", "7d", "30d", "90d"] as const;
