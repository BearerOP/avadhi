"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, Play, Plus, X } from "lucide-react";
import { ApiError, send } from "../../lib/api";
import { formatMs, hostOf } from "../../lib/format";
import { INTERVALS, isHttp, MONITOR_TYPES, PHASES, type MonitorSettings, type TestResult } from "../../lib/monitor";
import { useOrgPath, useOrgSlug } from "../../lib/org";
import type { MonitorType, Overview } from "../../lib/types";
import { useApi, useOverview } from "../../lib/use-data";
import { StatusDot } from "../uptime/Status";
import { BusyLabel, Field } from "../ui/controls";
import { Select } from "../ui/Select";
import { button, inputClass } from "../ui/styles";

// The choice that makes a new project instead of using one that exists.
const NEW = "";
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].map((value) => ({ value, label: value }));
const RECORDS = ["A", "AAAA", "CNAME", "MX", "NS", "TXT"].map((value) => ({ value, label: value }));
const times = (one: string, many: string) => [1, 2, 3, 4, 5].map((count) => ({ value: String(count), label: count === 1 ? one : `${count} ${many}` }));
const FAILURES = times("The first failed check", "failed checks in a row");
const SUCCESSES = times("The first good check", "good checks in a row");

export function NewMonitor({ projectId }: { projectId?: string }) {
  const { data, error } = useOverview();
  const teams = data?.teams.filter((team) => team.canOperate) ?? [];
  return (
    <Shell title="New monitor">
      {!data ? (
        <Waiting error={error?.message} />
      ) : teams.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">Your role does not allow adding monitors. A lead of your team can change it.</p>
      ) : (
        <Form overview={data} projectId={data.projects.some((project) => project.id === projectId) ? projectId : undefined} />
      )}
    </Shell>
  );
}

export function EditMonitor({ id }: { id: string }) {
  const { data: overview, error } = useOverview();
  // Always fresh: a saved copy could put old settings back.
  const settings = useApi<MonitorSettings>(`/website/${id}/settings`, { revalidateOnFocus: false, revalidateOnReconnect: false, dedupingInterval: 0 });
  return (
    <Shell title="Edit monitor" back={`/m/${id}`} backLabel={settings.data?.name ?? "Monitor"}>
      {!overview || !settings.data || settings.isValidating ? (
        <Waiting error={(settings.error ?? error)?.message} />
      ) : (
        <Form overview={overview} settings={settings.data} />
      )}
    </Shell>
  );
}

function Shell({ title, back = "", backLabel = "Monitors", children }: { title: string; back?: string; backLabel?: string; children: React.ReactNode }) {
  const path = useOrgPath();
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8">
      <Link
        href={path(back)}
        className="-ml-1 mb-5 inline-flex max-w-full items-center gap-1.5 rounded-md px-1 text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
      >
        <ArrowLeft className="size-4 shrink-0" />
        <span className="truncate">{backLabel}</span>
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </main>
  );
}

function Waiting({ error }: { error?: string }) {
  if (error) return <p className="mt-6 text-sm text-muted-foreground">{error}</p>;
  return (
    <div className="mt-6 animate-pulse space-y-4">
      <div className="h-56 rounded-2xl bg-foreground/[0.05]" />
      <div className="h-44 rounded-2xl bg-foreground/[0.05]" />
    </div>
  );
}

interface HeaderRow {
  key: number;
  name: string;
  /** null: stored, and kept as it is. */
  value: string | null;
}

let nextKey = 0;

function Form({ overview, settings, projectId }: { overview: Overview; settings?: MonitorSettings; projectId?: string }) {
  const router = useRouter();
  const path = useOrgPath();
  const org = useOrgSlug();
  const { mutate } = useSWRConfig();
  const teams = overview.teams.filter((team) => team.canOperate);
  const projects = overview.projects.filter((entry) => teams.some((team) => team.id === entry.teamId));

  const [type, setType] = useState<MonitorType>(settings?.type ?? "HTTP");
  const [url, setUrl] = useState(settings?.url ?? "");
  const [port, setPort] = useState(settings?.port ? String(settings.port) : "");
  const [keyword, setKeyword] = useState(settings?.keyword ?? "");
  const [statuses, setStatuses] = useState(settings?.statuses.join(", ") ?? "");
  const [dnsType, setDnsType] = useState(settings?.dnsType ?? "A");
  const [dnsExpected, setDnsExpected] = useState(settings?.dnsExpected ?? "");

  const [name, setName] = useState(settings?.name ?? "");
  const [project, setProject] = useState(settings?.projectId ?? projectId ?? NEW);
  const [projectName, setProjectName] = useState("");
  const [team, setTeam] = useState(teams[0]?.id ?? "");

  const [interval, setInterval] = useState(String(settings?.intervalSeconds ?? 300));
  const [failures, setFailures] = useState(String(settings?.failuresToAlert ?? 2));
  const [successes, setSuccesses] = useState(String(settings?.successesToClose ?? 1));
  const [timeout, setTimeoutSeconds] = useState(String(settings?.timeoutSeconds ?? 20));
  const [follow, setFollow] = useState(settings?.followRedirects ?? true);
  const [method, setMethod] = useState(settings?.method ?? "GET");
  const [body, setBody] = useState(settings?.body ?? "");
  const [user, setUser] = useState(settings?.auth?.user ?? "");
  // null: a password is stored, and is kept.
  const [password, setPassword] = useState<string | null>(settings?.auth?.hasPassword ? null : "");
  const [headers, setHeaders] = useState<HeaderRow[]>(() => (settings?.headers ?? []).map((entry) => ({ key: nextKey++, name: entry, value: null })));

  const custom = settings && (settings.method !== "GET" || settings.auth || settings.headers.length > 0 || !settings.followRedirects || settings.timeoutSeconds !== 20);
  const [advanced, setAdvanced] = useState(Boolean(custom));
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [result, setResult] = useState<{ of: string; found: TestResult } | null>(null);

  const http = isHttp(type);
  const errorAt = (field: string) => (problem?.field === field ? problem.message : null);
  // One address in two monitors is allowed, but is usually a mistake.
  const typed = url.trim().replace(/^[a-z]+:\/\//i, "").replace(/\/$/, "").toLowerCase();
  const twin = typed && overview.services.find((service) => service.id !== settings?.id && service.type === type && hostOf(service.url).replace(/\/$/, "").toLowerCase() === typed);
  const suggested = typed.split("/")[0] ?? "";

  const check = () => ({
    type,
    url,
    port: type === "TCP" ? port : undefined,
    keyword,
    statuses,
    dnsType,
    dnsExpected,
    method,
    body,
    auth: user ? (password === null ? { user } : { user, password }) : null,
    headers: headers.filter((row) => row.name || row.value).map((row) => (row.value === null ? { name: row.name } : { name: row.name, value: row.value })),
    timeoutSeconds: timeout,
    followRedirects: follow,
    intervalSeconds: Number(interval),
    failuresToAlert: failures,
    successesToClose: successes,
  });

  const fail = (error: unknown) => {
    const known = error instanceof ApiError;
    setProblem({ field: known ? error.field : undefined, message: known ? error.message : "Something went wrong. Try again." });
    if (known && ["method", "body", "authUser", "authPassword", "headers", "timeoutSeconds"].includes(error.field ?? "")) setAdvanced(true);
  };

  const test = async () => {
    setBusy("test");
    setProblem(null);
    const asked = check();
    try {
      setResult({ of: JSON.stringify(asked), found: await send<TestResult>("POST", "/website/test", { ...asked, id: settings?.id, org }) });
    } catch (error) {
      setResult(null);
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy("save");
    setProblem(null);
    try {
      const all = { ...check(), name: name.trim() || suggested };
      const saved = settings
        ? await send<{ id: string }>("PATCH", `/website/${settings.id}`, project !== NEW && project !== settings.projectId ? { ...all, projectId: project } : all)
        : await send<{ id: string }>("POST", "/website", project === NEW ? { ...all, projectName: projectName.trim(), teamId: team } : { ...all, projectId: project });
      toast.success(settings ? "Monitor saved" : "Monitor added. Its first check runs in a few seconds.");
      void mutate((key) => Array.isArray(key) && typeof key[0] === "string" && key[0].startsWith("/website") && !key[0].endsWith("/settings"));
      router.push(path(`/m/${saved.id}`));
    } catch (error) {
      fail(error);
      setBusy(null);
    }
  };

  const general = problem && !["url", "port", "keyword", "statuses", "dnsExpected", "name", "project", "method", "body", "authUser", "authPassword", "headers", "timeoutSeconds"].includes(problem.field ?? "") ? problem.message : "";

  return (
    <form onSubmit={save} noValidate className="mt-6 space-y-4">
      <Card title="What to monitor">
        <Labelled label="Alert when">{(id) => <Select id={id} value={type} onChange={setType} options={MONITOR_TYPES} />}</Labelled>

        <div className={`mt-4 grid gap-x-3 ${type === "TCP" ? "grid-cols-[minmax(0,1fr)_7rem]" : type === "DNS" ? "grid-cols-[minmax(0,1fr)_7rem]" : ""}`}>
          <Field
            label={http ? "Address" : "Host"}
            placeholder={type === "TCP" ? "db.example.com" : type === "DNS" ? "example.com" : "https://example.com"}
            value={url}
            autoFocus={!settings}
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setUrl(event.target.value)}
            error={errorAt("url")}
            hint={twin ? `${twin.name} already monitors this.` : undefined}
          />
          {type === "TCP" && (
            <Field label="Port" placeholder="5432" value={port} inputMode="numeric" autoComplete="off" onChange={(event) => setPort(event.target.value.replace(/\D/g, "").slice(0, 5))} error={errorAt("port")} />
          )}
          {type === "DNS" && <Labelled label="Record">{(id) => <Select id={id} value={dnsType} onChange={setDnsType} options={RECORDS} />}</Labelled>}
        </div>

        {(type === "KEYWORD" || type === "KEYWORD_ABSENT") && (
          <Field
            className="mt-1"
            label="Text"
            placeholder={type === "KEYWORD" ? "Welcome back" : "Database error"}
            value={keyword}
            maxLength={200}
            autoComplete="off"
            onChange={(event) => setKeyword(event.target.value)}
            error={errorAt("keyword")}
            hint="Upper and lower case do not matter. The first 1 MB of the page is searched."
          />
        )}
        {type === "STATUS" && (
          <Field className="mt-1" label="Expected codes" placeholder="200, 204" value={statuses} inputMode="text" autoComplete="off" onChange={(event) => setStatuses(event.target.value)} error={errorAt("statuses")} hint="Separated by commas." />
        )}
        {type === "DNS" && (
          <Field
            className="mt-1"
            label="Expected value"
            placeholder={dnsType === "MX" ? "mail.example.com" : dnsType === "TXT" ? "v=spf1" : dnsType === "A" ? "76.76.21.21" : ""}
            value={dnsExpected}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setDnsExpected(event.target.value)}
            error={errorAt("dnsExpected")}
            hint="Left empty, any record will do."
          />
        )}
      </Card>

      <Card title="Name and place">
        <Field label="Name" placeholder={suggested || "Marketing site"} value={name} maxLength={60} autoComplete="off" onChange={(event) => setName(event.target.value)} error={errorAt("name")} />
        <div className="mt-1 grid gap-3 sm:grid-cols-2">
          <Labelled label="Project" error={errorAt("project")}>
            {(id) => (
              <Select
                id={id}
                value={project}
                onChange={setProject}
                options={[...(settings ? [] : [{ value: NEW, label: "New project" }]), ...projects.map((entry) => ({ value: entry.id, label: entry.name }))]}
              />
            )}
          </Labelled>
          {project === NEW && (
            <Labelled label="Name of the project">
              {(id) => <input id={id} placeholder={name.trim() || suggested || "Same as the monitor"} value={projectName} maxLength={60} autoComplete="off" onChange={(event) => setProjectName(event.target.value)} className={inputClass} />}
            </Labelled>
          )}
          {project === NEW && teams.length > 1 && (
            <Labelled label="Team">{(id) => <Select id={id} value={team} onChange={setTeam} options={teams.map((entry) => ({ value: entry.id, label: entry.name }))} />}</Labelled>
          )}
        </div>
      </Card>

      <Card title="Checks and alerts">
        <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
          <Labelled label="Check" error={errorAt("intervalSeconds")}>{(id) => <Select id={id} value={interval} onChange={setInterval} options={INTERVALS} />}</Labelled>
          <span className="max-sm:hidden" />
          <Labelled label="Alert after">{(id) => <Select id={id} value={failures} onChange={setFailures} options={FAILURES} />}</Labelled>
          <Labelled label="Recovered after">{(id) => <Select id={id} value={successes} onChange={setSuccesses} options={SUCCESSES} />}</Labelled>
        </div>
        <Told projectId={project} team={teams.find((entry) => entry.id === team)?.name} />
      </Card>

      <section className="overflow-clip rounded-2xl border border-border bg-surface">
        <button
          type="button"
          aria-expanded={advanced}
          aria-controls="advanced"
          onClick={() => setAdvanced((value) => !value)}
          className="flex h-14 w-full items-center gap-2 px-5 text-left text-base font-semibold outline-none transition-colors duration-150 hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.04]"
        >
          Advanced
          <span className="truncate text-sm font-normal text-muted-foreground">{http ? "Login, headers, method, timeout" : "Timeout"}</span>
          <ChevronRight className={`ml-auto size-4 shrink-0 text-muted-foreground transition-[rotate] duration-200 ${advanced ? "rotate-90" : ""}`} />
        </button>
        <div id="advanced" hidden={!advanced} className="border-t border-border p-5">
          {http && (
            <>
              <div className="grid gap-x-3 sm:grid-cols-2">
                <Field label="User name" value={user} autoComplete="off" data-1p-ignore autoCapitalize="none" spellCheck={false} onChange={(event) => setUser(event.target.value)} error={errorAt("authUser")} hint="For basic authentication." />
                <Field
                  label="Password"
                  type="password"
                  value={password ?? ""}
                  placeholder={password === null ? "Saved" : ""}
                  autoComplete="new-password"
                  data-1p-ignore
                  onChange={(event) => setPassword(event.target.value)}
                  error={errorAt("authPassword")}
                  hint="Stored encrypted and never shown again."
                />
              </div>
              <Headers rows={headers} onChange={setHeaders} error={errorAt("headers")} />
            </>
          )}
          <div className={`grid items-start gap-x-3 gap-y-1 sm:grid-cols-2 ${http ? "mt-5" : ""}`}>
            {http && <Labelled label="Method" error={errorAt("method")}>{(id) => <Select id={id} value={method} onChange={setMethod} options={METHODS} />}</Labelled>}
            <Field label="Timeout in seconds" value={timeout} inputMode="numeric" autoComplete="off" onChange={(event) => setTimeoutSeconds(event.target.value.replace(/\D/g, "").slice(0, 2))} error={errorAt("timeoutSeconds")} hint="Up to 30." />
          </div>
          {http && method !== "GET" && method !== "HEAD" && (
            <Labelled label="Body" error={errorAt("body")} className="mt-1">
              {(id) => <textarea id={id} rows={4} value={body} maxLength={8000} spellCheck={false} onChange={(event) => setBody(event.target.value)} className={`${inputClass} h-auto resize-y py-2 font-mono text-[13px]`} />}
            </Labelled>
          )}
          {http && (
            <label className="mt-3 flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
              <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} className="size-4 accent-[var(--brand)]" />
              Follow redirects
            </label>
          )}
        </div>
      </section>

      <div aria-live="polite" className="empty:hidden">
        {/* It says nothing about settings changed since. */}
        {result && result.of === JSON.stringify(check()) && <Result result={result.found} />}
      </div>
      {general && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {general}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button type="button" className={`${button.secondary} mr-auto`} onClick={test} disabled={busy !== null || !url.trim()}>
          <BusyLabel busy={busy === "test"} working="Checking…">
            <Play />
            Run once now
          </BusyLabel>
        </button>
        <Link href={path(settings ? `/m/${settings.id}` : "")} className={`${button.ghost} max-sm:hidden`}>
          Cancel
        </Link>
        <button type="submit" className={button.primary} disabled={busy !== null || !url.trim()}>
          <BusyLabel busy={busy === "save"} working="Saving…">
            {settings ? "Save" : "Add monitor"}
          </BusyLabel>
        </button>
      </div>
    </form>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <h2 className="mb-4 text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Labelled({ label, error, className = "", children }: { label: string; error?: string | null; className?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-foreground">
        {label}
      </label>
      {children(id)}
      {error && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

/** Who hears about it first, so that is known before it is saved. */
function Told({ projectId, team }: { projectId: string; team?: string }) {
  const { data } = useApi<{ custom: boolean; steps: { afterMinutes: number; emails: string[] }[] }>(projectId ? `/project/${projectId}/escalation` : null);
  let text = `The leads and responders of ${team ?? "the team"} are told by email.`;
  if (projectId) {
    const first = data?.steps[0]?.emails;
    const more = (data?.steps.length ?? 1) - 1;
    text = first ? `First told: ${first.slice(0, 3).join(", ")}${first.length > 3 ? ` and ${first.length - 3} more` : ""}${more > 0 ? `, then ${more} more ${more === 1 ? "level" : "levels"}` : ""}.` : "";
  }
  return <p className="mt-4 min-h-5 border-t border-border pt-4 text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">{text}</p>;
}

function Headers({ rows, onChange, error }: { rows: HeaderRow[]; onChange: (rows: HeaderRow[]) => void; error: string | null }) {
  const set = (key: number, change: Partial<HeaderRow>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  return (
    <fieldset className="mt-3">
      <legend className="mb-1.5 text-sm font-medium">Headers</legend>
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={row.key} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2.5rem] items-center gap-2">
            <input aria-label={`Name of header ${index + 1}`} placeholder="X-Api-Key" value={row.name} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => set(row.key, { name: event.target.value })} className={inputClass} />
            <input
              aria-label={`Value of header ${index + 1}`}
              placeholder={row.value === null ? "Saved" : "Value"}
              value={row.value ?? ""}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => set(row.key, { value: event.target.value })}
              className={inputClass}
            />
            <button
              type="button"
              aria-label={`Remove header ${index + 1}`}
              onClick={() => onChange(rows.filter((other) => other.key !== row.key))}
              className="grid size-10 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 [&_svg]:size-4"
            >
              <X />
            </button>
          </div>
        ))}
      </div>
      {error && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
      {rows.length < 10 && (
        <button type="button" className={`${button.ghost} -ml-3 mt-1 h-9 px-3 text-[13px]`} onClick={() => onChange([...rows, { key: nextKey++, name: "", value: "" }])}>
          <Plus />
          Add a header
        </button>
      )}
    </fieldset>
  );
}

function Result({ result }: { result: TestResult }) {
  const phases = PHASES.filter(({ key }) => result.phases[key] !== null);
  return (
    <section aria-label="Result" className={`rounded-2xl border p-5 ${result.up ? "border-border bg-surface" : "border-red-500/30 bg-red-500/[0.06]"}`}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <StatusDot state={result.up ? "up" : "down"} />
        <span className="font-medium">{result.up ? "Up" : "Down"}</span>
        <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
          {result.cause ?? (result.statusCode ? `answered ${result.statusCode}` : "answered")} · {formatMs(result.ms)}
        </span>
      </p>
      {phases.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {phases.map(({ key, label }) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-mono text-sm tabular-nums">{formatMs(result.phases[key])}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
