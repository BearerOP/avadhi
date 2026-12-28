import type { DayBucket, PublicStatusPage } from "./types";

// An example page, so visitors see the real components with believable data.
// Days are counted back from today; the outages are fixed, not random.
function exampleDays(outages: Record<number, [up: number, down: number]>): DayBucket[] {
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  return Array.from({ length: 90 }, (_, index) => {
    const back = 89 - index;
    const [up, down] = outages[back] ?? [288, 0];
    return {
      date: new Date(today - back * 86_400_000).toISOString().slice(0, 10),
      up,
      down,
      avgMs: 180 + ((index * 37) % 60),
    };
  });
}

export const EXAMPLE_STATUS: PublicStatusPage = {
  slug: "example",
  title: "Acme status",
  description: null,
  overall: "operational",
  generatedAt: new Date(0).toISOString(),
  incidents: [],
  services: [
    { name: "Website", status: "up", lastCheckedAt: null, uptime90: 100, days: exampleDays({}) },
    { name: "API", status: "up", lastCheckedAt: null, uptime90: 99.93, days: exampleDays({ 61: [286, 2], 23: [272, 16] }) },
    { name: "Dashboard", status: "up", lastCheckedAt: null, uptime90: 99.71, days: exampleDays({ 44: [230, 58], 43: [281, 7], 9: [287, 1] }) },
  ],
};
