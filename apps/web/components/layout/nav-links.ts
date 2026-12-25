import { Activity, Radio, Settings, Siren } from "lucide-react";

export interface NavLink {
  /** After /o/<slug>. */
  path: string;
  label: string;
  icon: typeof Activity;
  /** Pressed after G, it goes there. */
  key: string;
  /** Paths, after /o/<slug>, that belong to this entry. */
  owns: (rest: string) => boolean;
}

export const NAV: NavLink[] = [
  { path: "", label: "Monitors", icon: Activity, key: "m", owns: (rest) => rest === "" || rest === "/new" || rest.startsWith("/m/") },
  { path: "/incidents", label: "Incidents", icon: Siren, key: "i", owns: (rest) => rest.startsWith("/incidents") },
  { path: "/status", label: "Status pages", icon: Radio, key: "p", owns: (rest) => rest.startsWith("/status") },
  { path: "/settings/overview", label: "Settings", icon: Settings, key: "s", owns: (rest) => rest.startsWith("/settings") },
];

/** Pages that bring their own frame, with a sidebar instead of the site's bar and footer. */
export const inApp = (pathname: string) => /^\/o\/[^/]+(\/(new|m|incidents|status|settings)(\/.*)?)?\/?$/.test(pathname);
