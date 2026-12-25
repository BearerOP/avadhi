import { Activity, Radio, Settings, Siren } from "lucide-react";

export interface NavLink {
  /** After /o/<slug>. */
  path: string;
  label: string;
  icon: typeof Activity;
  /** Paths, after /o/<slug>, that belong to this entry. */
  owns: (rest: string) => boolean;
}

export const NAV: NavLink[] = [
  { path: "", label: "Monitors", icon: Activity, owns: (rest) => rest === "" || rest === "/new" || rest.startsWith("/m/") },
  { path: "/incidents", label: "Incidents", icon: Siren, owns: (rest) => rest.startsWith("/incidents") },
  { path: "/status", label: "Status pages", icon: Radio, owns: (rest) => rest.startsWith("/status") },
  { path: "/settings/members", label: "Settings", icon: Settings, owns: (rest) => rest.startsWith("/settings") },
];
