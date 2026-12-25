"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Mail, Plus, User, Users, Webhook, X } from "lucide-react";
import { ApiError } from "../../lib/api";
import { minutesText, ROLE_GROUP, type Choices, type LevelWho, type Policy, type Step } from "../../lib/alerts";
import type { TeamRole } from "../../lib/org";
import { BusyLabel } from "../ui/controls";
import Menu, { type MenuItem } from "../ui/Menu";
import { Select } from "../ui/Select";
import { button, inputClass } from "../ui/styles";

const WAITS = [5, 10, 15, 30, 45, 60, 120, 240];
const MAX_LEVELS = 5;
const ROLES: TeamRole[] = ["LEAD", "RESPONDER", "VIEWER"];

type Row = Step & { key: number };
type Group = "roles" | "users" | "channels" | "emails";
const GROUP_ICON = { roles: Users, users: User, channels: Webhook, emails: Mail };
const rowsOf = (policy: Policy): Row[] => policy.steps.map((step, key) => ({ ...step, key }));
const plain = ({ steps, repeats, repeatAfter }: Policy) => JSON.stringify({ steps, repeats, repeatAfter });
const isEmpty = (step: Step) => step.emails.length + step.users.length + step.roles.length + step.channels.length === 0;

interface Props {
  policy: Policy;
  choices: Choices;
  onSave: (policy: Policy) => Promise<unknown>;
  onCancel?: () => void;
  /** Save stays off until something was changed. */
  onlyChanges?: boolean;
}

/** Who is told, level by level. Used for a team and for a project of its own. */
export default function PolicyForm({ policy, choices, onSave, onCancel, onlyChanges = false }: Props) {
  // The saved levels take the first numbers.
  const nextKey = useRef(MAX_LEVELS);
  const [rows, setRows] = useState<Row[]>(() => rowsOf(policy));
  const [repeats, setRepeats] = useState(String(policy.repeats));
  const [repeatAfter, setRepeatAfter] = useState(String(policy.repeatAfter));
  // The level an address is being typed into.
  const [typing, setTyping] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const value = (): Policy => ({ steps: rows.map(({ key: _key, ...step }) => step), repeats: Number(repeats), repeatAfter: Number(repeatAfter) });
  const changed = plain(value()) !== plain(policy);

  // Saved anew, here or by someone else: shown, unless there are changes here.
  // Those stay, without the people and channels that are gone.
  const [base, setBase] = useState(policy);
  if (plain(base) !== plain(policy)) {
    setBase(policy);
    if (plain(value()) === plain(base)) {
      setRows(rowsOf(policy));
      setRepeats(String(policy.repeats));
      setRepeatAfter(String(policy.repeatAfter));
      setTyping(null);
    } else {
      setRows(rows.map((row) => ({ ...row, users: row.users.filter((id) => choices.people.some((person) => person.id === id)), channels: row.channels.filter((id) => choices.channels.some((channel) => channel.id === id)) })));
    }
  }

  const change = (key: number, patch: Partial<Step>) => {
    setProblem("");
    setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };
  const put = (row: Row, group: Group, entry: string) => change(row.key, { [group]: [...new Set([...row[group], entry])] });
  const take = (row: Row, group: Group, entry: string) => change(row.key, { [group]: (row[group] as string[]).filter((other) => other !== entry) });

  const labelOf = (group: Group, entry: string) =>
    group === "roles" ? ROLE_GROUP[entry as TeamRole]
    : group === "users" ? (choices.people.find((person) => person.id === entry)?.name ?? "Someone who left")
    : group === "channels" ? (choices.channels.find((channel) => channel.id === entry)?.name ?? "A removed channel")
    : entry;

  const menuFor = (row: Row): MenuItem[] => [
    ...ROLES.filter((role) => !row.roles.includes(role)).map((role) => ({ label: ROLE_GROUP[role], icon: <Users />, onSelect: () => put(row, "roles", role) })),
    ...choices.people.filter((person) => !row.users.includes(person.id)).map((person, index) => ({ key: person.id, label: person.name, icon: <User />, separated: index === 0, onSelect: () => put(row, "users", person.id) })),
    ...choices.channels.filter((channel) => !row.channels.includes(channel.id)).map((channel, index) => ({ key: channel.id, label: channel.name, icon: <Webhook />, separated: index === 0, onSelect: () => put(row, "channels", channel.id) })),
    {
      label: "Email address…",
      icon: <Mail />,
      separated: true,
      onSelect: () => {
        setTyped("");
        setTyping(row.key);
      },
    },
  ];

  /** Adds what was typed, unless it is not an address: that stays to be corrected. */
  const addTyped = (row: Row, another = false) => {
    const entries = typed.toLowerCase().split(/[\s,;]+/).filter(Boolean);
    const bad = entries.find((entry) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry));
    if (bad) {
      setProblem(`"${bad}" is not an email address`);
      return;
    }
    if (entries.length > 0) change(row.key, { emails: [...new Set([...row.emails, ...entries])] });
    if (!another) setTyping(null);
    setTyped("");
  };

  /** Closes the email field and moves on to the level's Add button, which takes its place. */
  const leaveField = (field: HTMLElement, close: () => void) => {
    const place = field.parentElement;
    flushSync(close);
    place?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.focus();
  };

  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setProblem("");
        try {
          await onSave(value());
        } catch (error) {
          setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <ol className="space-y-3">
        {rows.map((row, index) => (
          <li key={row.key} className="rounded-xl border border-border p-3">
            <div className="flex min-h-9 items-center gap-2">
              <span className="shrink-0 whitespace-nowrap text-sm font-medium text-foreground">Level {index + 1}</span>
              {index === 0 ? (
                <span className="text-sm text-muted-foreground">at once</span>
              ) : (
                <>
                  <span className="text-sm text-muted-foreground">after</span>
                  <Select
                    aria-label={`When level ${index + 1} is told`}
                    value={String(row.afterMinutes)}
                    onChange={(next) => change(row.key, { afterMinutes: Number(next) })}
                    className="!h-9 !w-36"
                    options={[...new Set([...WAITS, row.afterMinutes])]
                      .sort((a, b) => a - b)
                      .filter((wait) => wait > (rows[index - 1]?.afterMinutes ?? 0) || wait === row.afterMinutes)
                      .map((wait) => ({ value: String(wait), label: minutesText(wait) }))}
                  />
                </>
              )}
              {rows.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove level ${index + 1}`}
                  title="Remove this level"
                  onClick={() => {
                    setProblem("");
                    // Whoever is first now is told at once.
                    setRows((list) => list.filter((entry) => entry.key !== row.key).map((entry, at) => (at === 0 ? { ...entry, afterMinutes: 0 } : entry)));
                  }}
                  className="-mr-1 ml-auto grid size-9 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {(["roles", "users", "channels", "emails"] as const).flatMap((group) =>
                row[group].map((entry) => {
                  const Icon = GROUP_ICON[group];
                  const label = labelOf(group, entry);
                  return (
                    <span key={`${group}:${entry}`} className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg bg-foreground/[0.06] pl-2 text-[13px] text-foreground">
                      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 truncate" title={label}>
                        {label}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${label} from level ${index + 1}`}
                        onClick={() => take(row, group, entry)}
                        className="relative grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
                      >
                        <X className="size-3.5" />
                      </button>
                    </span>
                  );
                })
              )}
              {typing === row.key ? (
                <input
                  autoFocus
                  aria-label={`Email address for level ${index + 1}`}
                  placeholder="name@example.com"
                  value={typed}
                  inputMode="email"
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => {
                    setProblem("");
                    setTyped(event.target.value);
                  }}
                  onBlur={() => addTyped(row)}
                  onKeyDown={(event) => {
                    // A comma is followed by the next address, so the field stays.
                    if (event.key === ",") {
                      event.preventDefault();
                      addTyped(row, true);
                    }
                    if (event.key === "Enter") {
                      event.preventDefault();
                      leaveField(event.currentTarget, () => addTyped(row));
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      leaveField(event.currentTarget, () => setTyping(null));
                    }
                  }}
                  className={`${inputClass} !h-8 !w-56 max-w-full`}
                />
              ) : (
                <Menu label={`Add to level ${index + 1}`} items={menuFor(row)} className={`${button.ghost} !h-8 !px-2.5 text-[13px]`}>
                  <Plus />
                  {isEmpty(row) ? "Choose who is told" : "Add"}
                </Menu>
              )}
            </div>
          </li>
        ))}
      </ol>

      {rows.length < MAX_LEVELS && (
        <button
          type="button"
          onClick={() => {
            const last = rows.at(-1)?.afterMinutes ?? 0;
            setRows((list) => [...list, { key: nextKey.current++, afterMinutes: list.length === 0 ? 0 : (WAITS.find((wait) => wait > last) ?? last + 60), emails: [], users: [], roles: [], channels: [] }]);
          }}
          className={`${button.ghost} mt-2 px-3`}
        >
          <Plus />
          Add a level
        </button>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-border pt-4 text-sm text-muted-foreground">
        <span>If nobody acknowledges,</span>
        <Select
          aria-label="If nobody acknowledges"
          value={repeats}
          onChange={setRepeats}
          className="!h-9 !w-44"
          options={[
            { value: "0", label: "stop there" },
            { value: "1", label: "start again once" },
            { value: "2", label: "start again twice" },
            { value: "3", label: "start again 3 times" },
          ]}
        />
        {repeats !== "0" && (
          <>
            <span>after</span>
            <Select
              aria-label="Wait before starting again"
              value={repeatAfter}
              onChange={setRepeatAfter}
              className="!h-9 !w-36"
              options={[...new Set([...WAITS, policy.repeatAfter])].sort((a, b) => a - b).map((wait) => ({ value: String(wait), label: minutesText(wait) }))}
            />
          </>
        )}
      </div>

      <p role="alert" className="mt-3 min-h-5 text-sm text-red-600 [overflow-wrap:anywhere] dark:text-red-400">
        {problem}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        {onCancel && (
          <button type="button" className={button.ghost} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className={button.primary} disabled={busy || rows.some(isEmpty) || (onlyChanges && !changed)}>
          <BusyLabel busy={busy} working="Saving…">
            Save
          </BusyLabel>
        </button>
      </div>
    </form>
  );
}

/** The levels in words, where they are only read. */
export function LevelList({ levels }: { levels: LevelWho[] }) {
  return (
    <ol className="divide-y divide-border rounded-xl border border-border">
      {levels.map((level, index) => (
        <li key={index} className="flex gap-4 px-3.5 py-3 text-sm">
          <span className="w-24 shrink-0 text-muted-foreground">{index === 0 ? "At once" : `After ${minutesText(level.afterMinutes)}`}</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{level.who.length > 0 ? level.who.map((who) => who.name).join(", ") : "Nobody right now, so the next level is told"}</span>
        </li>
      ))}
    </ol>
  );
}
