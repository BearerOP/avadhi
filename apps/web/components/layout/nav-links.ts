import { Activity, Radio, Settings } from "lucide-react";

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
  { path: "/status", label: "Status pages", icon: Radio, owns: (rest) => rest.startsWith("/status") },
  { path: "/settings/members", label: "Settings", icon: Settings, owns: (rest) => rest.startsWith("/settings") },
];
