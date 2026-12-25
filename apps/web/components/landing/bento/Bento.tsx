"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { Stage } from "../../stageshow/kit/stage";
import type { Act } from "../../stageshow/kit/act";
import { Bar, Text, Window } from "../../stageshow/kit/window";
import { LockScreen, Notification, Phone, WALLPAPER } from "../../stageshow/kit/phone";
import { Collapse, Count, Roll, States } from "../../stageshow/kit/motion";
import { Badge } from "../../stageshow/kit/controls/Badge";
import { Icon } from "../../stageshow/kit/parts/Icon";
import Logo from "../../layout/Logo";
import { button } from "../../ui/styles";
import "./look.css";
import "./bento.css";

// What Avadhi does, as five pictures (stageshow, references/bento.md).
//
//   Tile       Span   Kind        The one thing                         Moves
//   Dashboard  2 × 1  Hero UI     the services list, one going down     loops: checks land, API fails, recovers
//   Alerts     1 × 1  Object      a phone with the alert email          the notification drops in, once
//   Checks     1 × 1  Component   the log of one address                a new check lands on top, once
//   Incidents  1 × 1  Component   one incident, timed                   the minutes count, it resolves, once
//   Status     1 × 1  Stat        99.98% over ninety daily bars         the bars fill in, once
//
// One window in the grid (the hero's). Every picture is its own Stage at 1:1,
// as wide and as tall as its tile's picture slot, and the tile owns the crop.
// The hero is the only loop; the others play one beat as they scroll in.
//
// Each tile can also be used: four have a button that does the thing the tile
// is about (fail a service, send an alert, run a check, resolve an incident),
// and the fifth reads out any day you point at. What the visitor does is kept
// in the tile's own state and laid over the script's.

const two = (n: number) => String(n).padStart(2, "0");

const LEAD = 500;
const STEP = 110;

type Beat = { on: boolean };
const before: Beat = { on: false };
const after: Beat = { on: true };
const beat = (index: number) => async (a: Act<Beat>) => {
  await a.wait(LEAD + index * STEP);
  await a.set({ on: true });
};

// Made once: a new script function would make its Stage start over on every render.
const alertBeat = beat(1);
const checkBeat = beat(2);
const pageBeat = beat(4);

const noop = () => () => {};

/** The site's theme for the kit's own dark rules (the phone's frame). */
function useStageTheme(): "light" | "dark" {
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return mounted && resolvedTheme === "dark" ? "dark" : "light";
}

// The tile owns the crop, so each Stage is exactly the size of its slot.
function usePicture(width: number, height: number) {
  const ref = useRef<HTMLDivElement>(null);
  // Until it is measured the slot is hidden, so a default size is never seen.
  const [size, setSize] = useState({ width, height, ready: false });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const box = node.getBoundingClientRect();
      const next = { width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)), ready: true };
      setSize((old) => (old.ready && old.width === next.width && old.height === next.height ? old : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

function Tile({ area, title, line, action, children }: { area: string; title: string; line: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={`ab-tile ab-tile--${area}`} data-crop>
      <p className="ab-copy">
        <b>{title}</b> {line}
      </p>
      {children}
      {action && <div className="ab-act">{action}</div>}
    </section>
  );
}

function Action({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`${button.secondary} h-8 px-3.5 text-[13px]`}>
      {children}
    </button>
  );
}

/** A timer that is cleared when the tile goes away or is set again. */
function useTimer() {
  const ref = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(ref.current), []);
  return (run: () => void, after: number) => {
    window.clearTimeout(ref.current);
    ref.current = window.setTimeout(run, after);
  };
}

/* ---------------- Dashboard (hero, the one loop) ---------------- */

type Key = "web" | "api" | "dash";
type Live = { web: number; api: number; dash: number; down: boolean; checking: Key | null };

const live: Live = { web: 182, api: 241, dash: 318, down: false, checking: null };
const livePoster: Live = { web: 176, api: 241, dash: 318, down: true, checking: null };

// A check takes a moment: the dot pings, then the row has its answer.
async function check(a: Act<Live>, key: Key, result: Partial<Live>) {
  await a.set({ checking: key });
  await a.wait(700);
  await a.set({ checking: null, ...result });
}

// Every value that changes does so because a check came back, and the last
// round of checks returns the first figures, so the loop has no seam.
async function watch(a: Act<Live>) {
  await a.wait(1000);
  await check(a, "web", { web: 176 });
  await a.wait(900);
  await check(a, "api", { down: true });
  a.mark("down");
  await a.wait(2600);
  await check(a, "dash", { dash: 305 });
  await a.wait(900);
  await check(a, "api", { down: false, api: 228 });
  a.mark("up");
  await a.wait(2000);
  await check(a, "web", { web: 182 });
  await a.wait(250);
  await check(a, "api", { api: 241 });
  await a.wait(250);
  await check(a, "dash", { dash: 318 });
  await a.wait(1200);
}

type Day = "up" | "minor" | "partial" | "down";

// Forty of the ninety days fit the row; the bad ones are fixed, not random.
function days(bad: Record<number, Day>): Day[] {
  return Array.from({ length: 40 }, (_, index) => bad[index] ?? "up");
}

const SERVICES: { key: Key; name: string; uptime: string; days: Day[] }[] = [
  { key: "web", name: "Website", uptime: "100%", days: days({}) },
  { key: "api", name: "API", uptime: "99.93%", days: days({ 11: "minor", 29: "partial" }) },
  { key: "dash", name: "Dashboard", uptime: "99.71%", days: days({ 17: "down", 18: "minor", 34: "minor" }) },
];

const FILLER = [
  { name: 62, figure: 38 },
  { name: 84, figure: 44 },
];

function Days({ of }: { of: Day[] }) {
  return (
    <span className="ab-days" aria-hidden>
      {of.map((day, index) => (
        <i key={index} data-day={day} />
      ))}
    </span>
  );
}

const ms = (n: number) => `${Math.round(n)} ms`;

function Services({ s }: { s: Live }) {
  return (
    <Window url="avadhi.bearerop.in/dashboard" className="ab-window" body={{ "data-crop": "" }}>
      <div className="ab-board">
        <div className="ab-summary">
          <span className="ab-dot" data-state={s.down ? "down" : "up"} />
          <Roll className="ab-summary-text">{s.down ? "1 of 3 services is down" : "All 3 services are up"}</Roll>
        </div>
        <div className="ab-list">
          <div className="ab-row ab-row--head">
            <Text>Service</Text>
            <Text className="ab-col-days">Last 90 days</Text>
            <Text className="ab-col-uptime">Uptime</Text>
            <Text className="ab-col-ms">Response</Text>
          </div>
          {SERVICES.map((service) => {
            const down = service.key === "api" && s.down;
            return (
              <div key={service.key} className="ab-row">
                <span className="ab-name">
                  <span className="ab-dot" data-state={down ? "down" : "up"} data-checking={s.checking === service.key || undefined} />
                  <Text className="ab-name-text">{service.name}</Text>
                  {service.key === "api" && (
                    <Badge tone="danger" className="ab-down" data-on={down || undefined}>
                      HTTP 503
                    </Badge>
                  )}
                </span>
                <span className="ab-col-days">
                  <Days of={service.days} />
                </span>
                <Text className="ab-col-uptime ab-figure">{service.uptime}</Text>
                <span className="ab-col-ms ab-figure ab-figure--quiet">
                  <Count value={s[service.key]} format={ms} duration={600} />
                </span>
              </div>
            );
          })}
          {FILLER.map((row, index) => (
            <div key={index} className="ab-row">
              <span className="ab-name">
                <Bar w={8} h={8} r={4} tone={3} />
                <Bar w={row.name} h={6} tone={3} />
              </span>
              <span className="ab-col-days">
                <Bar w={200} h={18} r={3} tone={1} />
              </span>
              <span className="ab-col-uptime">
                <Bar w={row.figure} h={6} tone={2} />
              </span>
              <span className="ab-col-ms">
                <Bar w={row.figure - 6} h={6} tone={2} />
              </span>
            </div>
          ))}
        </div>
      </div>
    </Window>
  );
}

function Dashboard() {
  const theme = useStageTheme();
  const [picture, size] = usePicture(646, 300);
  // The visitor's own outage wins over the script for a while, then lets go.
  const [forced, setForced] = useState<boolean | null>(null);
  const later = useTimer();
  const toggle = () => {
    const down = forced !== true;
    setForced(down);
    later(() => setForced(null), down ? 12000 : 3500);
  };
  return (
    <Tile
      area="hero"
      title="A live dashboard."
      line="Every service, its history and its latest check."
      action={<Action onClick={toggle}>{forced === true ? "Bring the API back" : "Take the API down"}</Action>}
    >
      <div ref={picture} className="ab-picture" data-ready={size.ready || undefined} data-narrow={size.width < 520 || undefined}>
        <Stage<Live> width={size.width} height={size.height} initial={live} poster={livePoster} script={watch} play="loop" theme={theme} className="av-look ab-stage">
          {(s) => <Services s={forced === null ? s : { ...s, down: forced }} />}
        </Stage>
      </div>
    </Tile>
  );
}

/* ---------------- Alerts (object) ---------------- */

const ALERTS = [
  { name: "Checkout", cause: "HTTP 503" },
  { name: "API", cause: "Connection timed out" },
  { name: "Docs", cause: "HTTP 500" },
];

function Alerts() {
  const theme = useStageTheme();
  const [picture, size] = usePicture(316, 300);
  // The phone keeps the tile's gutter on both sides, so the banner is whole
  // and its type stays readable in a phone column.
  const phone = size.width - (size.width < 340 ? 56 : 40);
  const [sent, setSent] = useState(0);
  const [shown, setShown] = useState(true);
  const later = useTimer();
  // The banner leaves, then the next alert drops in.
  const send = () => {
    setShown(false);
    later(() => {
      setSent((n) => n + 1);
      setShown(true);
    }, 420);
  };
  const alert = ALERTS[sent % ALERTS.length]!;
  return (
    <Tile area="alert" title="Alerts that find someone." line="By email, Slack, Discord or webhook, one level after another." action={<Action onClick={send}>Send a test alert</Action>}>
      <div ref={picture} className="ab-picture" data-ready={size.ready || undefined}>
        <Stage<Beat> width={size.width} height={size.height} initial={before} poster={after} script={alertBeat} play="once" theme={theme} className="av-look ab-stage">
          {(s) => (
            <Phone width={phone} frame="pro" dark wallpaper={WALLPAPER} className="ab-phone" style={{ left: (size.width - phone) / 2 }}>
              <LockScreen size="satellite" stack="top">
                <Collapse open={s.on && shown} reveal="drop">
                  <Notification
                    icon={<Logo className="ab-mark" />}
                    title={`${alert.name} is down`}
                    body={`${alert.cause}. Acknowledge, or pass it on.`}
                    time=""
                  />
                </Collapse>
              </LockScreen>
            </Phone>
          )}
        </Stage>
      </div>
    </Tile>
  );
}

/* ---------------- Checks (component) ---------------- */

const LOG = [
  { at: "12:10", ms: "176 ms" },
  { at: "12:05", ms: "191 ms" },
  { at: "12:00", ms: "179 ms" },
  { at: "11:55", ms: "188 ms" },
  { at: "11:50", ms: "173 ms" },
  { at: "11:45", ms: "185 ms" },
  { at: "11:40", ms: "181 ms" },
  { at: "11:35", ms: "177 ms" },
];

function Line({ at, ms: took }: { at: string; ms: string }) {
  return (
    <div className="ab-line">
      <Text className="ab-line-at">{at}</Text>
      <Badge tone="success" className="ab-code">
        200
      </Badge>
      <Text className="ab-line-ms">{took}</Text>
    </div>
  );
}

/** A line the visitor asked for: it opens its own space as it arrives. */
function Fresh(props: { at: string; ms: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <Collapse open={open}>
      <Line {...props} />
    </Collapse>
  );
}

const RESPONSES = [181, 169, 194, 176, 187, 172];

function Checks() {
  const theme = useStageTheme();
  const [picture, size] = usePicture(316, 200);
  const [extra, setExtra] = useState<{ at: string; ms: string }[]>([]);
  const [checking, setChecking] = useState(false);
  const later = useTimer();
  // The dot pings while the check is out, then its line lands on top.
  const run = () => {
    setChecking(true);
    later(() => {
      setChecking(false);
      setExtra((lines) => {
        const minutes = 12 * 60 + 20 + lines.length * 5;
        const at = `${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;
        return [{ at, ms: `${RESPONSES[lines.length % RESPONSES.length]} ms` }, ...lines];
      });
    }, 650);
  };
  return (
    <Tile
      area="checks"
      title="Checked every five minutes."
      line="Or every minute. Pages, ports and DNS records."
      action={
        <Action onClick={run} disabled={checking}>
          Run a check now
        </Action>
      }
    >
      <div ref={picture} className="ab-picture" data-ready={size.ready || undefined}>
        <Stage<Beat> width={size.width} height={size.height} initial={before} poster={after} script={checkBeat} play="once" theme={theme} className="av-look ab-stage">
          {(s) => (
            <div className="ab-log">
              <div className="ab-log-head">
                <span className="ab-dot" data-state="up" data-checking={!s.on || checking || undefined} />
                <Text className="ab-log-url">acme.dev/health</Text>
              </div>
              {extra.map((line) => (
                <Fresh key={line.at} {...line} />
              ))}
              <Collapse open={s.on}>
                <Line at="12:15" ms="184 ms" />
              </Collapse>
              {LOG.map((line) => (
                <Line key={line.at} {...line} />
              ))}
            </div>
          )}
        </Stage>
      </div>
    </Tile>
  );
}

/* ---------------- Incidents (component) ---------------- */

type Incident = { seconds: number; resolved: boolean };
const opened: Incident = { seconds: 62, resolved: false };
const closed: Incident = { seconds: 847, resolved: true };

// The clock runs on while it is open; the first good check closes it.
async function incident(a: Act<Incident>) {
  await a.wait(LEAD + 3 * STEP);
  await a.set({ seconds: 847 });
  await a.wait(1700);
  await a.set({ resolved: true });
}

// A running clock, mm:ss, so every digit has its place from the start.
const elapsed = (n: number) => `${two(Math.floor(Math.round(n) / 60))}:${two(Math.round(n) % 60)}`;

const LENGTHS = [331, 1262, 95];

function Incidents() {
  const theme = useStageTheme();
  const [picture, size] = usePicture(316, 200);
  // Reopening starts another incident at another length; resolving closes it.
  const [mine, setMine] = useState<Incident | null>(null);
  const [round, setRound] = useState(0);
  const open = mine !== null && !mine.resolved;
  const act = () => {
    if (open) return setMine({ ...mine, resolved: true });
    setMine({ seconds: LENGTHS[round % LENGTHS.length]!, resolved: false });
    setRound((n) => n + 1);
  };
  return (
    <Tile
      area="incident"
      title="Incidents, timed."
      line="Opened when a check fails twice, closed by the next good one."
      action={<Action onClick={act}>{open ? "Resolve it" : "Open another"}</Action>}
    >
      <div ref={picture} className="ab-picture" data-ready={size.ready || undefined}>
        <Stage<Incident> width={size.width} height={size.height} initial={opened} poster={closed} script={incident} play="once" theme={theme} className="av-look ab-stage">
          {(script) => {
            const s = mine ?? script;
            return (
            <div className="ab-incident">
              <div className="ab-incident-top">
                <Text className="ab-incident-name">Docs</Text>
                <States
                  value={s.resolved ? "resolved" : "ongoing"}
                  align="end"
                  states={{
                    ongoing: (
                      <Badge tone="danger" dot className="ab-pill">
                        Ongoing
                      </Badge>
                    ),
                    resolved: (
                      <Badge tone="success" className="ab-pill" icon={<Icon name="check" size={12} />}>
                        Resolved
                      </Badge>
                    ),
                  }}
                />
              </div>
              <Text className="ab-incident-cause">Connection timed out</Text>
              <div className="ab-incident-facts">
                <span className="ab-fact">
                  <Text className="ab-fact-label">Started</Text>
                  <Text className="ab-fact-value">09:42</Text>
                </span>
                <span className="ab-fact">
                  <Text className="ab-fact-label">Duration</Text>
                  <span className="ab-fact-value">
                    <Count value={s.seconds} format={elapsed} duration={1400} />
                  </span>
                </span>
              </div>
              <div className="ab-incident-rest">
                <Bar w={150} h={6} tone={2} />
                <Bar w={110} h={6} tone={2} />
              </div>
            </div>
            );
          }}
        </Stage>
      </div>
    </Tile>
  );
}

/* ---------------- Status page (stat) ---------------- */

const NINETY: Day[] = Array.from({ length: 60 }, (_, index) => (index === 21 ? "minor" : index === 47 ? "partial" : "up"));

const DAY_UPTIME: Record<Day, string> = { up: "100%", minor: "99.2%", partial: "96.4%", down: "91.0%" };
const readDay = (index: number) => {
  const ago = NINETY.length - 1 - index;
  return `${ago === 0 ? "Today" : ago === 1 ? "Yesterday" : `${ago} days ago`} · ${DAY_UPTIME[NINETY[index]!]} uptime`;
};

function StatusPage() {
  const theme = useStageTheme();
  const [picture, size] = usePicture(316, 200);
  // Point at a day and the line above the bars reads it out.
  const [day, setDay] = useState<number | null>(null);
  return (
    <Tile area="page" title="Ninety days, in public." line="One bar a day, on a page anyone can open.">
      <div ref={picture} className="ab-picture" data-ready={size.ready || undefined}>
        <Stage<Beat> width={size.width} height={size.height} initial={before} poster={after} script={pageBeat} play="once" theme={theme} className="av-look ab-stage">
          {(s) => (
            <div className="ab-stat">
              <div className="ab-stat-number">99.98%</div>
              <Text className="ab-stat-label" data-day={day === null ? undefined : NINETY[day]}>
                {day === null ? "All systems operational" : readDay(day)}
              </Text>
              <span className="ab-days ab-days--tall" data-on={s.on || undefined} aria-hidden onPointerLeave={() => setDay(null)}>
                {NINETY.map((state, index) => (
                  <i key={index} data-day={state} style={{ transitionDelay: `${index * 14}ms` }} onPointerEnter={() => setDay(index)} />
                ))}
              </span>
            </div>
          )}
        </Stage>
      </div>
    </Tile>
  );
}

export default function Bento() {
  return (
    <div className="avadhi-bento">
      <div className="ab-grid">
        <Dashboard />
        <Alerts />
        <Checks />
        <Incidents />
        <StatusPage />
      </div>
    </div>
  );
}
