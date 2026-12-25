"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from "lucide-react";
import { ApiError, api, send } from "../../lib/api";
import { useOverview, useStatusPages } from "../../lib/use-data";
import type { ServiceSummary, StatusPageDto, ProjectDto } from "../../lib/types";
import { CopyButton, Field, Segmented } from "../ui/controls";
import { button, inputClass, small } from "../ui/styles";
import { Select } from "../ui/Select";
import { StatusDot } from "../uptime/Status";
import EmptyState from "../app/EmptyState";
import Page from "../app/Page";
import ConfirmDialog from "../dashboard/ConfirmDialog";

const MAX_PAGES = 10;
const PRODUCTION_ORIGIN = "https://avadhi.bearerop.in";

const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");

const useOrigin = () =>
  useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => PRODUCTION_ORIGIN
  );

const ABOUT = "A public page, a widget for your own site and a badge, all showing the monitors you choose.";

export default function StatusPageEditor() {
  const pages = useStatusPages();
  const overview = useOverview();
  // "new" is the empty form; otherwise the id of the page being edited.
  const [selected, setSelected] = useState<string | null>(null);

  const list = pages.data;
  const services = overview.data?.services;
  const current = list?.find((page) => page.id === selected) ?? (selected === "new" ? undefined : list?.[0]);
  const teams = overview.data?.teams.filter((team) => team.canOperate) ?? [];
  const mayChange = (teamId?: string) => (teamId ? teams.some((team) => team.id === teamId) : teams.length > 0);
  const creating = teams.length > 0 && selected === "new";
  const failed = pages.error ?? overview.error;
  const waiting = list === undefined || services === undefined;
  const empty = waiting ? Boolean(failed) : !creating && !current;

  return (
    <Page
      title="Status pages"
      body={empty ? "full" : "wide"}
      actions={
        list && list.length > 0 && (
          <>
            {list.length > 1 && (
              <Select
                aria-label="Status page"
                compact
                className="h-8! w-auto! min-w-32 max-w-56"
                value={creating ? "" : (current?.id ?? "")}
                options={[...(creating ? [{ value: "", label: "New page" }] : []), ...list.map((page) => ({ value: page.id, label: page.title }))]}
                onChange={(id) => id && setSelected(id)}
              />
            )}
            {list.length < MAX_PAGES && !creating && mayChange() && (
              <button type="button" className={`${button.primary} ${small}`} onClick={() => setSelected("new")}>
                <Plus />
                New page
              </button>
            )}
          </>
        )
      }
    >
      {!empty && <p className="mb-8 max-w-prose text-sm text-muted-foreground text-pretty">{ABOUT}</p>}
      {list === undefined || services === undefined ? (
        failed ? (
          <EmptyState
            drawing="missing"
            title="The status pages could not be loaded"
            action={
              <button
                type="button"
                className={button.secondary}
                onClick={() => {
                  pages.mutate();
                  overview.mutate();
                }}
              >
                Try again
              </button>
            }
          >
            {failed.message}
          </EmptyState>
        ) : (
          <div className="grid animate-pulse gap-10 lg:grid-cols-2">
            <div className="h-96 rounded-2xl bg-foreground/[0.05]" />
            <div className="h-96 rounded-2xl bg-foreground/[0.05]" />
          </div>
        )
      ) : !creating && !current ? (
        <EmptyState
          drawing="status"
          title={mayChange() ? "Show people your status" : "No status pages yet"}
          action={
            mayChange() && (
              <button type="button" className={button.primary} onClick={() => setSelected("new")}>
                <Plus />
                New page
              </button>
            )
          }
        >
          {ABOUT}
        </EmptyState>
      ) : !creating && current && !mayChange(current.teamId) ? (
        // Someone who may only look still gets the link and the snippets.
        <div className="max-w-xl">
          <SharePanel page={current} version={0} />
        </div>
      ) : (
        <Editor
          // A different page, or the empty form, starts from a clean state.
          key={creating ? "new" : current?.id}
          page={creating ? undefined : current}
          teams={creating ? teams : []}
          services={services}
          projects={overview.data?.projects ?? []}
          canCancel={creating}
          onCancel={() => setSelected(null)}
          onSaved={(page) => {
            pages.mutate();
            setSelected(page?.id ?? null);
          }}
        />
      )}
    </Page>
  );
}

interface EditorProps {
  page?: StatusPageDto;
  /** The teams a new page can belong to. */
  teams: { id: string; name: string }[];
  services: ServiceSummary[];
  projects: ProjectDto[];
  canCancel: boolean;
  onCancel: () => void;
  onSaved: (page: StatusPageDto | null) => void;
}

function Editor({ page, teams, services: everything, projects, canCancel, onCancel, onSaved }: EditorProps) {
  const [team, setTeam] = useState(page?.teamId ?? teams[0]?.id ?? "");
  // A page shows only what its own team owns.
  const services = useMemo(() => {
    const owned = new Set(projects.filter((project) => project.teamId === team).map((project) => project.id));
    return everything.filter((service) => service.projectId && owned.has(service.projectId));
  }, [everything, projects, team]);
  const [title, setTitle] = useState(page?.title ?? "");
  const [slug, setSlug] = useState(page?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(page));
  const [description, setDescription] = useState(page?.description ?? "");
  const [chosen, setChosen] = useState<{ websiteId: string; label: string }[]>(
    () => page?.services.map((entry) => ({ websiteId: entry.websiteId, label: entry.label ?? "" })) ?? []
  );
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Bumped after a save so the preview frame loads the new version.
  const [version, setVersion] = useState(0);

  const availability = useSlugCheck(slug, page);
  const byId = useMemo(() => new Map(services.map((service) => [service.id, service])), [services]);
  // A project's name, for services that share their project with others.
  const projectOf = (service: ServiceSummary) => {
    const shared = services.filter((other) => other.projectId && other.projectId === service.projectId).length > 1;
    return shared ? (projects.find((project) => project.id === service.projectId)?.name ?? null) : null;
  };
  const picked = chosen.filter((entry) => byId.has(entry.websiteId));
  const others = services.filter((service) => !picked.some((entry) => entry.websiteId === service.id));

  const dirty =
    !page ||
    title.trim() !== page.title ||
    slug !== page.slug ||
    description.trim() !== (page.description ?? "") ||
    JSON.stringify(picked.map((entry) => [entry.websiteId, entry.label.trim() || null])) !==
      JSON.stringify(page.services.map((entry) => [entry.websiteId, entry.label]));

  const move = (index: number, by: number) =>
    setChosen((list) => {
      const next = list.filter((entry) => byId.has(entry.websiteId));
      const target = index + by;
      const moved = next[index];
      const swapped = next[target];
      if (!moved || !swapped) return list;
      next[index] = swapped;
      next[target] = moved;
      return next;
    });

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem(null);
    const body = {
      title,
      slug,
      description: description.trim() || null,
      services: picked.map((entry) => ({ websiteId: entry.websiteId, label: entry.label.trim() || null })),
    };
    try {
      const saved = page
        ? await send<StatusPageDto>("PATCH", `/status-page/${page.id}`, body)
        : await send<StatusPageDto>("POST", "/status-page", { ...body, teamId: team });
      // The public copies are cached; ask for fresh ones (the old address too,
      // if it changed). If this fails they still refresh within a minute.
      await fetch("/api/status/revalidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slugs: [saved.slug, ...(page && page.slug !== saved.slug ? [page.slug] : [])] }),
      }).catch(() => undefined);
      toast.success(page ? "Status page saved" : "Status page published");
      setVersion((value) => value + 1);
      onSaved(saved);
    } catch (error) {
      const known = error instanceof ApiError;
      setProblem({
        field: known ? error.field : undefined,
        message: known ? error.message : "Something went wrong. Try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid items-start gap-x-12 gap-y-12 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form onSubmit={save} noValidate>
        {teams.length > 1 && (
          <div className="mb-4">
            <label htmlFor="status-team" className="mb-1.5 block text-sm font-medium">
              Team
            </label>
            <Select id="status-team" value={team} onChange={setTeam} options={teams.map((entry) => ({ value: entry.id, label: entry.name }))} />
          </div>
        )}
        <Field
          label="Title"
          placeholder="Acme status"
          value={title}
          maxLength={80}
          autoComplete="off"
          onChange={(event) => {
            setTitle(event.target.value);
            if (!slugTouched) setSlug(slugify(event.target.value));
          }}
          error={problem?.field === "title" ? problem.message : null}
        />
        <Field
          label="Address"
          prefix="/status/"
          placeholder="acme"
          value={slug}
          maxLength={40}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"));
          }}
          error={problem?.field === "slug" ? problem.message : availability.available === false ? availability.reason : null}
          hint={
            availability.available === true && (!page || slug !== page.slug)
              ? "This address is free."
              : "Lowercase letters, numbers and dashes."
          }
          className="mt-2"
        />
        <div className="mt-3">
          <label htmlFor="status-description" className="mb-1.5 block text-sm font-medium">
            Description <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <textarea
            id="status-description"
            rows={2}
            maxLength={200}
            value={description}
            placeholder="Live status of our website and API."
            onChange={(event) => setDescription(event.target.value)}
            aria-invalid={problem?.field === "description"}
            className={`${inputClass} h-auto resize-none py-2`}
          />
          <p className="mt-1.5 min-h-4 text-xs text-red-600 dark:text-red-400">
            {problem?.field === "description" ? problem.message : ""}
          </p>
        </div>

        <fieldset className="mt-3">
          <legend className="text-sm font-medium">Monitors on this page</legend>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Shown in this order. A public name replaces the monitor's own name; addresses are never shown.
          </p>

          {services.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              Add a monitor first, then choose it here.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
              {picked.map((entry, index) => {
                const service = byId.get(entry.websiteId);
                if (!service) return null;
                return (
                  <li key={entry.websiteId} className="flex items-center gap-2 py-2 pl-3 pr-1.5">
                    <input
                      type="checkbox"
                      checked
                      aria-label={`Show ${service.name}`}
                      onChange={() => setChosen((list) => list.filter((item) => item.websiteId !== entry.websiteId))}
                      className="size-4 shrink-0 accent-teal-600"
                    />
                    <StatusDot state={service.status} />
                    <input
                      value={entry.label}
                      maxLength={60}
                      placeholder={service.name}
                      aria-label={`Public name for ${service.name}`}
                      onChange={(event) =>
                        setChosen((list) =>
                          list.map((item) =>
                            item.websiteId === entry.websiteId ? { ...item, label: event.target.value } : item
                          )
                        )
                      }
                      className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-1.5 text-sm text-foreground outline-none placeholder:text-foreground focus:bg-foreground/[0.04] focus:placeholder:text-muted-foreground"
                    />
                    <MoveButton label={`Move ${service.name} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                      <ArrowUp />
                    </MoveButton>
                    <MoveButton
                      label={`Move ${service.name} down`}
                      disabled={index === picked.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown />
                    </MoveButton>
                  </li>
                );
              })}
              {others.map((service) => (
                <li key={service.id} className="flex h-12 items-center gap-2 pl-3 pr-1.5">
                  <input
                    type="checkbox"
                    checked={false}
                    aria-label={`Show ${service.name}`}
                    onChange={() =>
                      setChosen((list) => [...list.filter((item) => byId.has(item.websiteId)), { websiteId: service.id, label: "" }])
                    }
                    className="size-4 shrink-0 accent-teal-600"
                  />
                  <StatusDot state={service.status} />
                  <span className="min-w-0 flex-1 truncate px-1.5 text-sm text-muted-foreground" title={service.name}>
                    {projectOf(service) && <span className="text-muted-foreground/70">{projectOf(service)} · </span>}
                    {service.name}
                  </span>
                  {/* The first unlisted service of a project offers the rest of it too. */}
                  {projectOf(service) && others.find((other) => other.projectId === service.projectId) === service &&
                    others.filter((other) => other.projectId === service.projectId).length > 1 && (
                      <button
                        type="button"
                        className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-brand outline-none hover:bg-brand/10 focus-visible:ring-2 focus-visible:ring-brand/50"
                        onClick={() =>
                          setChosen((list) => [
                            ...list.filter((item) => byId.has(item.websiteId)),
                            ...others
                              .filter((other) => other.projectId === service.projectId)
                              .map((other) => ({ websiteId: other.id, label: "" })),
                          ])
                        }
                      >
                        Add all of {projectOf(service)}
                      </button>
                    )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1.5 min-h-4 text-xs text-red-600 dark:text-red-400">
            {problem?.field === "services" ? problem.message : ""}
          </p>
        </fieldset>

        <p role="alert" className="min-h-5 text-sm text-red-600 dark:text-red-400">
          {problem && !problem.field ? problem.message : ""}
        </p>

        <div className="mt-2 flex items-center gap-2">
          <button
            type="submit"
            className={button.primary}
            disabled={saving || !dirty || !title.trim() || !slug || availability.available === false}
          >
            {saving ? "Saving…" : page ? "Save changes" : "Publish page"}
          </button>
          {canCancel && (
            <button type="button" className={button.ghost} onClick={onCancel}>
              Cancel
            </button>
          )}
          {page && (
            <button type="button" className={`${button.ghost} ml-auto`} onClick={() => setDeleting(true)}>
              <Trash2 />
              Delete page
            </button>
          )}
        </div>
      </form>

      {page ? (
        <SharePanel page={page} version={version} />
      ) : (
        <div className="rounded-2xl border border-dashed border-border px-6 py-14 text-center">
          <p className="text-sm font-medium">The link, widget and badge appear here</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">
            Publish the page and you get an address to share and a snippet to paste into your own site.
          </p>
        </div>
      )}

      {page && (
        <ConfirmDialog
          open={deleting}
          onClose={() => setDeleting(false)}
          title={`Delete “${page.title}”?`}
          body="The public page, the widget and the badge stop working wherever they are used. Your monitors and their history are kept."
          action="Delete page"
          onConfirm={async () => {
            await send("DELETE", `/status-page/${page.id}`);
            await fetch("/api/status/revalidate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ slugs: [page.slug] }),
            }).catch(() => undefined);
            toast.success("Status page deleted");
            onSaved(null);
          }}
        />
      )}
    </div>
  );
}

function MoveButton({ label, children, ...props }: { label: string; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-4"
      {...props}
    >
      {children}
    </button>
  );
}

/** Asks, a moment after typing stops, whether an address can be used. */
function useSlugCheck(slug: string, page?: StatusPageDto) {
  const [result, setResult] = useState<{ slug: string; available: boolean; reason: string | null } | null>(null);
  const unchanged = Boolean(page) && slug === page?.slug;

  useEffect(() => {
    if (!slug || unchanged) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const answer = await api<{ available: boolean; reason: string | null }>(
          `/status-page/slug-available?slug=${encodeURIComponent(slug)}${page ? `&except=${page.id}` : ""}`
        );
        if (!cancelled) setResult({ slug, ...answer });
      } catch {
        // Saving checks again, so a failed lookup here is not a problem.
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, unchanged, page]);

  // An answer only counts for the address it was asked about.
  if (unchanged || !result || result.slug !== slug) return { available: null, reason: null };
  return { available: result.available, reason: result.reason };
}

type Snippet = "widget" | "iframe" | "badge";
type WidgetTheme = "auto" | "light" | "dark";

function SharePanel({ page, version }: { page: StatusPageDto; version: number }) {
  const origin = useOrigin();
  const [snippet, setSnippet] = useState<Snippet>("widget");
  const [theme, setTheme] = useState<WidgetTheme>("auto");

  const link = `${origin}/status/${page.slug}`;
  const themeQuery = theme === "auto" ? "" : `?theme=${theme}`;
  const code: Record<Snippet, string> = {
    widget: `<script async src="${origin}/embed.js" data-slug="${page.slug}"${theme === "auto" ? "" : ` data-theme="${theme}"`}></script>`,
    iframe: `<iframe src="${origin}/embed/${page.slug}${themeQuery}" title="Service status" width="100%" height="320" style="border:0"></iframe>`,
    badge: `<a href="${link}"><img src="${origin}/api/badge/${page.slug}" alt="Service status" height="20"></a>`,
  };

  return (
    <aside aria-label="Share">
      <h2 className="text-sm font-medium">Public link</h2>
      <div className="mt-1.5 flex items-center gap-2">
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          title={link}
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border px-3 font-mono text-[13px] text-foreground transition-colors hover:bg-foreground/[0.03]"
        >
          <span className="truncate">{link.replace(/^https?:\/\//, "")}</span>
          <ExternalLink className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </a>
        <CopyButton text={link} />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Add it to your site</h2>
        <Segmented
          label="Kind of snippet"
          value={snippet}
          onChange={setSnippet}
          options={[
            { value: "widget", label: "Widget" },
            { value: "iframe", label: "Iframe" },
            { value: "badge", label: "Badge" },
          ]}
        />
      </div>
      <p className="mt-1.5 min-h-10 text-xs text-muted-foreground">
        {snippet === "widget" && "Paste where the widget should appear. It sizes itself to its content and stays up to date."}
        {snippet === "iframe" && "For builders that do not allow scripts. Set the height to suit the number of monitors."}
        {snippet === "badge" && "A small image for a README or a footer, linked to the status page."}
      </p>

      <div className="mt-2 rounded-xl border border-border bg-foreground/[0.03]">
        <pre className="overflow-x-auto whitespace-pre-wrap break-all p-3.5 font-mono text-xs leading-relaxed text-foreground">
          <code>{code[snippet]}</code>
        </pre>
        <div className="flex items-center justify-between gap-3 border-t border-border px-2.5 py-2">
          {snippet === "badge" ? (
            <span className="pl-1 text-xs text-muted-foreground">Add ?label=uptime to change the left side.</span>
          ) : (
            <Segmented
              label="Widget colours"
              value={theme}
              onChange={setTheme}
              options={[
                { value: "auto", label: "Auto" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
            />
          )}
          <CopyButton text={code[snippet]} label="Copy code" />
        </div>
      </div>

      <h2 className="mt-8 text-sm font-medium">Preview</h2>
      {snippet === "badge" ? (
        <div className="mt-2 flex h-24 items-center justify-center rounded-xl border border-border">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={version} src={`/api/badge/${page.slug}?v=${version}`} alt="Status badge" height={20} />
        </div>
      ) : (
        <WidgetPreview key={`${page.slug}-${theme}-${version}`} slug={page.slug} query={themeQuery} />
      )}
    </aside>
  );
}

/** The real widget, in a frame, sized by the same message embed.js listens to. */
function WidgetPreview({ slug, query }: { slug: string; query: string }) {
  const [height, setHeight] = useState(260);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== "avadhi:status-height" || event.data.slug !== slug) return;
      const next = Number(event.data.height);
      if (next > 0 && next < 5000) setHeight(next);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [slug]);

  return (
    <iframe
      src={`/embed/${slug}${query}`}
      title="Widget preview"
      className="mt-2 block w-full border-0"
      style={{ height, colorScheme: "normal" }}
    />
  );
}
