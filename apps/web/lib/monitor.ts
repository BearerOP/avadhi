import type { MonitorType, PhaseTimes } from "./types";

export const MONITOR_TYPES: { value: MonitorType; label: string; hint: string }[] = [
  { value: "HTTP", label: "The address is unavailable", hint: "It does not answer, or answers with an error." },
  { value: "KEYWORD", label: "A page does not contain some text", hint: "It is up, but shows the wrong thing." },
  { value: "KEYWORD_ABSENT", label: "A page contains some text", hint: "Such as an error message." },
  { value: "STATUS", label: "The status is not the expected one", hint: "Only the codes you list count as up." },
  { value: "TCP", label: "A port does not answer", hint: "Databases, SSH and other servers." },
  { value: "DNS", label: "A DNS record is missing or wrong", hint: "The name stops pointing where it should." },
];

const KIND: Record<MonitorType, string> = { HTTP: "HTTP", KEYWORD: "Keyword", KEYWORD_ABSENT: "Keyword", STATUS: "Status code", TCP: "TCP port", DNS: "DNS" };
export const kindOf = (type: MonitorType) => KIND[type];

export const isHttp = (type: MonitorType) => type !== "TCP" && type !== "DNS";

export const INTERVALS = [
  { value: "60", label: "Every minute" },
  { value: "180", label: "Every 3 minutes" },
  { value: "300", label: "Every 5 minutes" },
  { value: "600", label: "Every 10 minutes" },
  { value: "1800", label: "Every 30 minutes" },
];

export const everyText = (seconds: number) => (seconds === 60 ? "every minute" : `every ${Math.round(seconds / 60)} minutes`);

export const PHASES: { key: keyof PhaseTimes; label: string }[] = [
  { key: "dns", label: "Name lookup" },
  { key: "connect", label: "Connection" },
  { key: "tls", label: "TLS handshake" },
  { key: "wait", label: "Waiting" },
  { key: "transfer", label: "Transfer" },
];

/** A monitor's settings as the API gives them to its form. */
export interface MonitorSettings {
  id: string;
  teamId: string;
  name: string;
  projectId: string | null;
  type: MonitorType;
  url: string;
  port: number | null;
  keyword: string | null;
  statuses: number[];
  dnsType: string | null;
  dnsExpected: string | null;
  method: string;
  body: string | null;
  auth: { user: string; hasPassword: boolean } | null;
  /** Names only: the values are never sent back. */
  headers: string[];
  timeoutSeconds: number;
  followRedirects: boolean;
  intervalSeconds: number;
  failuresToAlert: number;
  successesToClose: number;
}

export interface TestResult {
  up: boolean;
  cause: string | null;
  statusCode: number | null;
  ms: number;
  phases: Record<keyof PhaseTimes, number | null>;
}
