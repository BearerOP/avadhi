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

export interface Overview {
  generatedAt: string;
  services: ServiceSummary[];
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
