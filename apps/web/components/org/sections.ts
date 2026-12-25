export const SECTIONS = [
  { key: "members", label: "Members" },
  { key: "teams", label: "Teams" },
  { key: "alerts", label: "Alerts" },
  { key: "general", label: "General" },
  { key: "audit", label: "Audit log" },
] as const;

export type Section = (typeof SECTIONS)[number]["key"];

export const isSection = (value: string): value is Section => SECTIONS.some((section) => section.key === value);
