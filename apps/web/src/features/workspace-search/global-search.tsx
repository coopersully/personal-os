import type { WorkspaceAccess } from "@personal-os/client-features/navigation";
import { localDateToIso, type SearchableWorkspace } from "@personal-os/domain";
import { useQueries } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { ActionButton as Button } from "@/components/action-button";
import {
  ArrowRightIcon,
  CalendarIcon,
  CommentIcon,
  FileTextIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
} from "@/components/icons";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useWorkspaceAccess } from "@/navigation/access";
import { workspaceDefinitions } from "@/navigation/manifest";
import { parseCalendarDateQuery } from "../calendar/search-date";
import { settingsFieldId } from "../settings/settings-fields";
import { settingsPath } from "../settings/settings-routes";
import { matchingSettings, type SettingsSearchGroup } from "../settings/settings-search";
import { useWorkspacePreferences } from "../workspace-settings/preferences";
import { type SearchAction, type SearchOption, workspaceCatalog } from "./catalog";
import { openSearchResult } from "./search";

const searchable = ["calendar", "tasks", "mail", "finances"] as const;
const labels = {
  all: "All",
  calendar: "Calendar",
  tasks: "Tasks",
  mail: "Mail",
  finances: "Finances",
  settings: "Settings",
};
type Scope = keyof typeof labels;
type Props = {
  current: string;
  owner: string;
  timeZone: string;
  settings: SettingsSearchGroup[];
  onAction: (action: SearchAction) => void;
};
type Result = Pick<SearchOption, "title" | "href" | "kind"> &
  Partial<SearchOption> & { source: string };

const shortcuts = [
  ...workspaceDefinitions,
  { label: "Agent Chat", path: "/agent-chat", icon: CommentIcon },
  { label: "Settings", path: "/settings", icon: SettingsIcon },
];

export function GlobalSearch(props: Props) {
  const [open, setOpen] = useState(false);
  const previous = useRef<HTMLElement | null>(null);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-nohmi-search=""
        aria-haspopup="dialog"
        aria-label="Search nohmi"
        title="Search nohmi (⌘F)"
        onClick={() => {
          previous.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          setOpen(true);
        }}
      >
        <SearchIcon aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            const target = previous.current;
            if (target?.isConnected && target !== document.body && !target.closest("[inert]")) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          className="nohmi-search top-[max(7.5dvh,calc(50dvh-18rem))] translate-y-0 origin-top flex max-h-[min(36rem,85dvh)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[38rem]"
        >
          <DialogTitle className="sr-only">Search nohmi</DialogTitle>
          <SearchPanel
            {...props}
            close={() => {
              previous.current = null;
              setOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function destinations(
  query: string,
  scope: Scope,
  settings: SettingsSearchGroup[],
  timeZone: string,
  access: WorkspaceAccess,
) {
  const workspaces = searchable.filter(access.includes);
  const rows: Result[] = [];
  if (scope === "all") {
    for (const item of shortcuts) {
      if (!access.opens(item.path)) continue;
      const preview = item.path === "/agent-chat" ? "Coordinator" : "";
      const term = query.toLowerCase();
      if (item.label.toLowerCase().includes(term) || preview.toLowerCase().includes(term))
        rows.push({
          source: "Go to",
          kind: "Navigation",
          title: item.label,
          href: item.path,
          preview,
        });
    }
  }
  if (access.includes("calendar") && (scope === "all" || scope === "calendar")) {
    const date = query && parseCalendarDateQuery(query, timeZone);
    if (date)
      rows.unshift({
        source: "Calendar",
        kind: "Date",
        title: `Go to ${date.detail}`,
        href: `/calendar?view=day&follow=0&date=${localDateToIso(date.date)}`,
      });
  }
  if (scope !== "settings" && (query || scope !== "all")) {
    for (const workspace of scope === "all" ? workspaces : [scope]) {
      for (const option of workspaceCatalog(workspace, query)) {
        if (scope === "all" && option.kind === "Settings") continue;
        rows.push({
          ...option,
          source: labels[workspace],
          preview: option.kind === "Navigation" ? "" : option.preview,
        });
      }
    }
  }
  if (scope === "settings" || (scope === "all" && query)) {
    const { results, fieldResults } = matchingSettings(settings, query);
    for (const { items } of results)
      for (const item of items)
        rows.push({
          source: "Settings",
          kind: "Settings",
          title: item.label,
          href: settingsPath(item.id),
        });
    for (const { field, section } of fieldResults)
      rows.push({
        source: section.label,
        kind: "Settings",
        title: field.label,
        href: `${settingsPath(field.section)}&field=${encodeURIComponent(settingsFieldId(field))}`,
      });
  }
  return rows;
}

function SearchPanel({
  current,
  owner,
  timeZone,
  settings,
  onAction,
  close,
}: Props & { close: () => void }) {
  const access = useWorkspaceAccess();
  const workspaces = searchable.filter(access.includes);
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [scope, setScope] = useState<Scope>("all");
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const [offset, setOffset] = useState(0);
  const [active, setActive] = useState<string>();
  const term = query.trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(term), 180);
    return () => window.clearTimeout(timer);
  }, [term]);

  const archive = {
    calendar: useWorkspacePreferences("calendar").data?.preferences.includeArchivedInSearch,
    tasks: useWorkspacePreferences("tasks").data?.preferences.includeArchivedInSearch,
    mail: useWorkspacePreferences("mail").data?.preferences.includeArchivedInSearch,
    finances: useWorkspacePreferences("finances").data?.preferences.includeArchivedInSearch,
  };
  const sources = workspaces.filter((w) => scope === "all" || scope === w);
  const limit = scope === "all" ? 4 : 20;
  const ready = term !== "" && term === settled;
  const records = useQueries({
    queries: (ready ? sources : []).map((workspace) => {
      const includeArchived = archive[workspace] ?? false;
      return {
        queryKey: [
          "workspace-search",
          workspace,
          term,
          offset,
          includeArchived,
          "all",
          limit,
          owner,
        ],
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          api.searchWorkspace(
            workspace,
            { q: term, offset, limit, includeArchived, kind: "all" },
            signal,
          ),
        retry: false,
      };
    }),
  });
  const rows: Result[] = [];
  const failed: string[] = [];
  let more: number | null = null;
  records.forEach(({ data, isError }, index) => {
    const workspace = sources[index] as SearchableWorkspace;
    const source = labels[workspace];
    if (isError || data?.unavailable?.length) failed.push(source);
    for (const item of data?.items ?? []) rows.push({ ...item, source });
    if (data?.nextOffset != null) {
      if (scope === "all")
        rows.push({
          source,
          kind: "More",
          title: `See all ${source} results`,
          href: "",
          id: workspace,
        });
      else more = data.nextOffset;
    }
  });
  const links = useMemo(
    () => destinations(term, scope, settings, timeZone, access),
    [term, scope, settings, timeZone, access],
  );
  if (!offset) rows.push(...links);
  const busy = !!term && sources.length > 0 && (!ready || records.some((r) => r.isPending));
  const key = (item: Result) => [item.source, item.kind, item.id, item.href].join(":");
  const selected = rows.findIndex((r) => key(r) === active);
  const index = selected >= 0 ? selected : rows.length && !busy ? 0 : -1;
  function reset() {
    setActive(undefined);
    list.current?.scrollTo?.(0, 0);
    input.current?.focus();
  }
  function changeScope(value: Scope) {
    setScope(value);
    setOffset(0);
    reset();
  }
  function choose(row: Result) {
    if (row.kind === "More") return changeScope(row.id as SearchableWorkspace);
    close();
    if (row.action) onAction(row.action);
    else if (row.href === "/agent-chat") window.dispatchEvent(new Event("nohmi-reveal-chat"));
    else openSearchResult(row.href, navigate);
  }
  const scopes: Scope[] = [...workspaces, "settings"];
  scopes.sort((a, b) => Number(b === current) - Number(a === current));
  scopes.unshift("all");
  return (
    <>
      <div className="flex shrink-0 items-center gap-3 px-5 py-4 pr-12">
        <SearchIcon className="size-5 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={id}
          aria-activedescendant={index >= 0 ? `${id}-${index}` : undefined}
          aria-label="Search nohmi"
          placeholder="Search nohmi"
          maxLength={200}
          className="min-w-0 flex-1 bg-transparent text-base outline-none"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOffset(0);
            reset();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && rows[index]) {
              event.preventDefault();
              choose(rows[index]);
              return;
            }
            if (!rows.length || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
            event.preventDefault();
            const next =
              event.key === "ArrowDown"
                ? (index + 1) % rows.length
                : index <= 0
                  ? rows.length - 1
                  : index - 1;
            const row = rows[next];
            if (row) setActive(key(row));
            document.getElementById(`${id}-${next}`)?.scrollIntoView?.({ block: "nearest" });
          }}
        />
      </div>
      <fieldset
        aria-label="Search scope"
        className="flex shrink-0 flex-wrap gap-1 border-b px-3 pb-3"
      >
        {scopes.map((value) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={scope === value ? "secondary" : "ghost"}
            className="rounded-full"
            aria-pressed={scope === value}
            onClick={() => changeScope(value)}
          >
            {labels[value]}
          </Button>
        ))}
      </fieldset>
      <div ref={list} className="min-h-0 overflow-y-auto overscroll-contain p-2">
        <div role="status" className="px-3 text-xs text-muted-foreground empty:hidden">
          {busy
            ? "Searching…"
            : failed.length
              ? `Some results unavailable in ${failed.join(", ")}.`
              : !rows.length
                ? "No matches found."
                : ""}
        </div>
        {failed.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            disabled={records.some((r) => r.isFetching)}
            onClick={async () => {
              const id = toast.loading("Retrying search…");
              const results = await Promise.all(
                records
                  .filter((r) => r.isError || r.data?.unavailable?.length)
                  .map((r) => r.refetch()),
              );
              if (results.some((r) => r.isError || r.data?.unavailable?.length))
                toast.error("Some results are still unavailable.", { id });
              else toast.success("Search updated", { id });
            }}
          >
            Retry search
          </Button>
        )}
        <div role="listbox" aria-label="Search results" id={id}>
          {rows.map((row, i) => {
            const Icon =
              row.source === "Go to"
                ? (shortcuts.find((item) => item.path === row.href)?.icon ?? ArrowRightIcon)
                : row.kind === "Settings"
                  ? SettingsIcon
                  : row.kind === "Action"
                    ? PlusIcon
                    : row.kind === "Date"
                      ? CalendarIcon
                      : row.kind === "Navigation" || row.kind === "More"
                        ? ArrowRightIcon
                        : FileTextIcon;
            return (
              <button
                type="button"
                tabIndex={-1}
                key={key(row)}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === index}
                className="flex w-full text-left cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-muted aria-selected:bg-accent aria-selected:text-accent-foreground"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(row)}
              >
                <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span data-user-content className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{row.title}</span>{" "}
                  {row.preview && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {row.preview}
                    </span>
                  )}
                </span>
                {row.source !== "Go to" && (
                  <span className="shrink-0 text-xs text-muted-foreground">{row.source}</span>
                )}
              </button>
            );
          })}
        </div>
        {(offset > 0 || more != null) && (
          <div className="flex justify-between p-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={!offset}
              onClick={() => {
                setOffset(offset - limit);
                reset();
              }}
            >
              Previous results
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={more == null}
              onClick={() => {
                if (more != null) setOffset(more);
                reset();
              }}
            >
              More results
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
