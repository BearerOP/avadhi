import type { TeamRole } from "./org";

export interface Step {
  afterMinutes: number;
  emails: string[];
  users: string[];
  roles: TeamRole[];
  channels: string[];
}

export interface Policy {
  steps: Step[];
  repeats: number;
  repeatAfter: number;
}

/** A level as a person reads it. */
export interface LevelWho {
  afterMinutes: number;
  who: { name: string; channel: boolean }[];
}

export type ChannelKind = "SLACK" | "DISCORD" | "WEBHOOK";
export interface ChannelDto {
  id: string;
  kind: ChannelKind;
  name: string;
  problem: string | null;
}

/** What a level can name. */
export interface Choices {
  people: { id: string; name: string; email: string; role: TeamRole | null }[];
  channels: ChannelDto[];
}

export interface TeamAlerts extends Choices {
  team: { id: string; name: string };
  canEdit: boolean;
  canAddChannels: boolean;
  custom: boolean;
  policy: Policy;
  levels: LevelWho[];
  monitor: { id: string; name: string } | null;
}

export interface ProjectAlerts extends Choices {
  project: string;
  team: { id: string; name: string };
  canEdit: boolean;
  custom: boolean;
  policy: Policy;
  levels: LevelWho[];
  teamLevels: LevelWho[];
}

export interface IncidentPage {
  open: IncidentRow[];
  past: IncidentRow[];
  more: boolean;
}

export interface IncidentRow {
  id: string;
  test: boolean;
  monitor: { id: string; name: string };
  project: string | null;
  cause: string;
  startedAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
}

export interface IncidentDto {
  id: string;
  test: boolean;
  cause: string;
  statusCode: number | null;
  startedAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  monitor: { id: string; name: string; url: string };
  project: string | null;
  team: { id: string; name: string };
  canOperate: boolean;
  told: { name: string; channel: boolean; at: string; unavailable: boolean }[];
  canStepAside: boolean;
  next: { at: string; who: string[] } | null;
  events: { id: string; at: string; kind: string; actor: string | null; text: string; level: number | null }[];
}

export const KIND_NAME: Record<ChannelKind, string> = { SLACK: "Slack", DISCORD: "Discord", WEBHOOK: "Webhook" };
export const ROLE_GROUP: Record<TeamRole, string> = { LEAD: "All leads", RESPONDER: "All responders", VIEWER: "All viewers" };

export const minutesText = (minutes: number) =>
  minutes % 1440 === 0 ? `${minutes / 1440} day${minutes === 1440 ? "" : "s"}` : minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} minutes`;

/** "Ankit, Priya and 3 more". */
export const someNames = (names: string[], most = 3) => (names.length <= most ? names.join(", ") : `${names.slice(0, most).join(", ")} and ${names.length - most} more`);
