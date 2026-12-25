import type { OverallState, ServiceState } from "../../lib/types";

const DOT: Record<ServiceState, string> = {
  up: "bg-up",
  down: "bg-down",
  pending: "bg-muted-foreground/50",
  paused: "bg-muted-foreground/50",
};

export const STATE_LABEL: Record<ServiceState, string> = {
  up: "Operational",
  down: "Down",
  pending: "Waiting for first check",
  paused: "Paused",
};

/** A coloured dot. Always shown next to words, never as the only signal. */
export function StatusDot({ state, pulse = false, className = "" }: { state: ServiceState; pulse?: boolean; className?: string }) {
  return (
    <span className={`relative inline-flex size-2 shrink-0 ${className}`} aria-hidden="true">
      {pulse && (state === "up" || state === "down") && (
        <span className={`absolute inset-0 animate-ping rounded-full opacity-60 motion-reduce:hidden ${DOT[state]}`} />
      )}
      <span className={`relative size-2 rounded-full ${DOT[state]}`} />
    </span>
  );
}

const TEXT: Record<ServiceState, string> = {
  up: "text-brand",
  down: "text-red-600 dark:text-red-400",
  pending: "text-muted-foreground",
  paused: "text-muted-foreground",
};

export function StatusLabel({ state, className = "" }: { state: ServiceState; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium ${TEXT[state]} ${className}`}>
      <StatusDot state={state} />
      {STATE_LABEL[state]}
    </span>
  );
}

export const OVERALL: Record<OverallState, { title: string; tone: ServiceState }> = {
  operational: { title: "All systems operational", tone: "up" },
  partial: { title: "Some systems are down", tone: "down" },
  major: { title: "Major outage", tone: "down" },
  pending: { title: "Waiting for the first checks", tone: "pending" },
  paused: { title: "Monitoring is paused", tone: "paused" },
};
