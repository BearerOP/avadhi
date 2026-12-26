// What a page shows while it has nothing to list: a small line drawing, what
// belongs here, and the one thing to do next.

type Drawing = "monitors" | "incidents" | "status" | "team" | "search" | "missing";

// Each drawing is one outline, stacked three deep, with its details on the
// front one only. Drawn flat in a 50 by 56 box; FACE leans them all alike.
const DRAWINGS: Record<Drawing, { outline: string; details: React.ReactNode }> = {
  monitors: {
    outline: "M5 5h40a5 5 0 0 1 5 5v36a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V10a5 5 0 0 1 5-5Z",
    details: <path pathLength={1} d="M8 29h8l4.5-11 8.5 21 4.5-10H42" />,
  },
  incidents: {
    outline: "M21 6.5a4.6 4.6 0 0 1 8 0l20.2 36.5a4.6 4.6 0 0 1-4 6.8H4.8a4.6 4.6 0 0 1-4-6.8Z",
    details: <path pathLength={1} d="M25 20v13M25 40.5v.01" />,
  },
  status: {
    outline: "M5 5h40a5 5 0 0 1 5 5v36a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V10a5 5 0 0 1 5-5Z",
    details: <path pathLength={1} d="M0 16h50M9 26v15M15.4 26v15M21.8 26v15M28.2 33v8M34.6 26v15M41 26v15" />,
  },
  team: {
    outline: "M5 5h40a5 5 0 0 1 5 5v36a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V10a5 5 0 0 1 5-5Z",
    details: <path pathLength={1} d="M25 15a6 6 0 1 1 0 12a6 6 0 1 1 0-12ZM12.5 41a12.5 9.5 0 0 1 25 0" />,
  },
  search: {
    outline: "M24 5a20 20 0 0 1 15.6 32.5l9 9a2.8 2.8 0 0 1-4 4l-9-9A20 20 0 1 1 24 5Z",
    details: <path pathLength={1} d="M12 25a12 12 0 0 1 12-12" />,
  },
  missing: {
    outline: "M5 0h29l16 13v38a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5a5 5 0 0 1 5-5Z",
    details: <path pathLength={1} d="M10 18h30M10 25.5h30M10 33h30M10 40.5h15" />,
  },
};

const FACE = "matrix(1 0.1 0.08 1 0 0)";
/** From the back to the front: how far along the stack, how faint, and where it goes as the stack fans out under the pointer. */
const LAYERS = [
  { x: 2, y: 18, line: "stroke-foreground/20", fan: "group-hover/empty:[translate:-4px_4px] group-hover/empty:stroke-foreground/35" },
  { x: 10.5, y: 9.5, line: "stroke-foreground/40", fan: "group-hover/empty:stroke-foreground/55" },
  { x: 19, y: 1, line: "stroke-foreground/90", fan: "group-hover/empty:[translate:4px_-4px] group-hover/empty:stroke-foreground" },
];

function Stack({ drawing }: { drawing: Drawing }) {
  const { outline, details } = DRAWINGS[drawing];
  return (
    <svg viewBox="0 0 76 82" className="h-[5.125rem] w-19 overflow-visible fill-[var(--page)] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.4]" aria-hidden="true">
      {LAYERS.map(({ x, y, line, fan }, index) => {
        const front = index === LAYERS.length - 1;
        return (
          <g key={x} className={`av-fan ${line} ${fan}`}>
            <g transform={`translate(${x} ${y})`}>
              {/* Its thickness: the same outline a little behind it. */}
              <path d={outline} transform={`translate(-2 1.8) ${FACE}`} className={front ? "stroke-foreground/60" : undefined} />
              <path d={outline} transform={FACE} />
              {front && (
                <g transform={FACE} className={`av-mark fill-none stroke-foreground/50 ${drawing === "incidents" ? "group-hover/empty:stroke-minor" : "group-hover/empty:stroke-brand"}`}>
                  {details}
                </g>
              )}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

interface Props {
  drawing: Drawing;
  title: string;
  children: React.ReactNode;
  /** The button, when there is something to do. */
  action?: React.ReactNode;
  /** The page's own heading, where no bar above names the page. */
  as?: "h1" | "h2";
  /** In a column with a title of its own: lines up under it. */
  inColumn?: boolean;
}

export default function EmptyState({ drawing, title, children, action, as: Heading = "h2", inColumn = false }: Props) {
  return (
    <div className={inColumn ? "py-4" : "grid flex-1 place-items-center px-6 pb-24 pt-16"}>
      <div className="group/empty w-full max-w-[21rem]">
        <Stack drawing={drawing} />
        <Heading className="mt-7 text-[15px] font-medium text-foreground text-balance">{title}</Heading>
        <p className="mt-2 text-sm text-muted-foreground text-pretty">{children}</p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  );
}
