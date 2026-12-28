"use client";

import { EXAMPLE_STATUS } from "../../lib/example-status";
import { OverallBanner, ServiceRows } from "../status/StatusBoard";

/** The real status board with made-up data, as a visitor of a status page sees it. */
export default function ExampleBoard() {
  return (
    <figure>
      <div className="overflow-hidden rounded-[20px] border border-border bg-surface p-4 sm:p-5">
        <OverallBanner page={EXAMPLE_STATUS} />
        <div className="mt-2 -mx-1 sm:-mx-0">
          <ServiceRows page={EXAMPLE_STATUS} />
        </div>
      </div>
      <figcaption className="mt-3 text-xs text-muted-foreground">An example with made-up data. Point at a bar to read that day.</figcaption>
    </figure>
  );
}
