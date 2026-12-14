import { resolveNavigation } from "@personal-os/client-features/navigation";
import { localDateToIso, type SearchableWorkspace } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { ActionButton as Button } from "@/components/action-button";
import { FilterTrigger } from "@/components/data-view-controls";
import { ExpandableSearch } from "@/components/expandable-search";
import {
  ApprovalHandIcon,
  ArrowRightIcon,
  CalendarIcon,
  FileTextIcon,
  FilterIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
} from "@/components/icons";
import { PageSearchIcon } from "@/components/page-search";
import { Badge } from "@/components/ui/badge";
import { Button as CompactSearchButton } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { hasGlass } from "@/features/desktop/glass";
import { useIsMobile } from "@/hooks/use-mobile";
import { parseCalendarDateQuery } from "../calendar/search-date";
import { useWorkspacePreferences } from "../workspace-settings/preferences";
import { type SearchAction, type SearchOption, workspaceCatalog } from "./catalog";

/**
 * A result opens through the shared navigation contract, so a server link in a legacy shape
 * (for example `/mail?view=all&thread=<id>`) reaches the same canonical location, and the same
 * renderer, as any other link to that record. An invalid link opens its recovery with a notice.
 */
export function openSearchResult(href: string, navigate: (href: string) => void) {
  const resolution = resolveNavigation(href, { keepScreens: false });
  if (resolution.action !== "redirect") return navigate(href);
  navigate(resolution.href);
  if (resolution.notice) toast.error(resolution.notice);
}

/** Workspace discovery is separate from the current page's URL filters. */
export function WorkspaceFinder({
  workspace,
  onAction,
  timeZone = "UTC",
}: {
  workspace: SearchableWorkspace;
  onAction?: (action: SearchAction) => void;
  timeZone?: string;
}) {
  const compact = useIsMobile();
  const [activation, setActivation] = useState(0);
  useEffect(() => {
    const focusSearch = () => {
      setActivation((current) => current + 1);
    };
    window.addEventListener("personal-os:workspace-search", focusSearch);
    return () => window.removeEventListener("personal-os:workspace-search", focusSearch);
  }, []);
  const label = `Search ${workspace[0]?.toUpperCase()}${workspace.slice(1)}`;
  return (
    <div className="workspace-finder" data-search-workspace={workspace} data-compact={compact}>
      <FinderInput
        workspace={workspace}
        label={label}
        timeZone={timeZone}
        {...(onAction ? { onAction } : {})}
        activation={activation}
        compact={compact}
      />
    </div>
  );
}
function FinderInput({
  workspace,
  label,
  timeZone,
  onAction,
  activation = 0,
  compact,
}: {
  workspace: SearchableWorkspace;
  label: string;
  timeZone: string;
  onAction?: (action: SearchAction) => void;
  activation?: number;
  compact: boolean;
}) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputFocus = useRef(false);
  const registerInput = useCallback((input: HTMLInputElement | null) => {
    if (!input) {
      // Capture ownership before a breakpoint removes the currently focused input.
      restoreInputFocus.current = inputRef.current === document.activeElement;
    }
    inputRef.current = input;
  }, []);
  const anchorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activation) {
      const button = anchorRef.current
        ?.closest(".page-finder[data-expanded=false]")
        ?.querySelector<HTMLButtonElement>(":scope > button");
      if (button) button.click();
      else inputRef.current?.focus();
      setOpen(true);
    }
  }, [activation]);
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const [offset, setOffset] = useState(0);
  const local = hasGlass() && ["tasks", "mail", "calendar"].includes(workspace);
  const [selectedFilter, setFilter] = useState("all");
  const filter = local ? "content" : selectedFilter;
  const [choosingType, setChoosingType] = useState(false);
  const needsRecords = ["all", "content", "reviews"].includes(filter);
  const recordKind = filter === "content" ? "content" : filter === "reviews" ? "reviews" : "all";
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shouldFocus = open && (compact || restoreInputFocus.current);
    restoreInputFocus.current = false;
    if (shouldFocus) inputRef.current?.focus();
  }, [compact, open]);
  const preferences = useWorkspacePreferences(workspace);
  const [archiveOverride, setArchiveOverride] = useState<boolean | null>(null);
  const includeArchived =
    archiveOverride ?? preferences.data?.preferences.includeArchivedInSearch ?? true;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(query.trim());
      setOffset(0);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);
  const records = useQuery({
    queryKey: ["workspace-search", workspace, settled, offset, includeArchived, recordKind],
    queryFn: ({ signal }) =>
      api.searchWorkspace(
        workspace,
        { q: settled, offset, includeArchived, kind: recordKind },
        signal,
      ),
    enabled: open && settled.length > 0 && needsRecords,
  });
  const current = query.trim() === settled;
  const shortcuts = local
    ? []
    : workspaceCatalog(workspace, query).filter(
        (option) =>
          filter === "all" ||
          (filter === "settings" && option.kind === "Settings") ||
          (filter === "actions" && ["Navigation", "Action"].includes(option.kind)) ||
          (filter === "reviews" && option.kind === "Review"),
      );
  const date = workspace === "calendar" ? parseCalendarDateQuery(query, timeZone) : undefined;
  const options: SearchOption[] = [
    ...(date && ["all", "content"].includes(filter)
      ? [
          {
            id: date.key,
            kind: "Date",
            title: `Go to ${date.detail}`,
            preview: "Show this day in Calendar",
            state: null,
            href: `/calendar?view=day&follow=0&date=${localDateToIso(date.date)}`,
          },
        ]
      : []),
    ...(current && needsRecords ? (records.data?.items ?? []) : []),
    ...shortcuts,
  ];
  const groupLabel = (option: SearchOption) =>
    ["Date", "Settings", "Review", "Action", "Navigation"].includes(option.kind)
      ? option.kind
      : "Content";
  const groups = ["Date", "Content", "Review", "Settings", "Navigation", "Action"]
    .map((label) => ({ label, items: options.filter((option) => groupLabel(option) === label) }))
    .filter((group) => group.items.length);
  const orderedOptions = groups.flatMap((group) => group.items);
  const select = (option: SearchOption) => {
    setOpen(false);
    setQuery("");
    if (option.action) onAction?.(option.action);
    else openSearchResult(option.href, navigate);
  };
  const results = (
    <>
      {(!local || query.trim()) && (
        <div className="workspace-finder-toolbar">
          {!local && (
            <Button
              size="sm"
              variant="ghost"
              aria-label="Search result type"
              aria-expanded={choosingType}
              onClick={() => setChoosingType(!choosingType)}
            >
              <FilterIcon aria-hidden="true" />
              {
                {
                  all: "All results",
                  content: "Content",
                  settings: "Settings",
                  actions: "Navigation and actions",
                  reviews: "Reviews",
                }[filter as "all"]
              }
            </Button>
          )}
          <FilterTrigger
            compact
            label="Include archive"
            aria-label="Include archive"
            active={includeArchived}
            count={includeArchived ? 1 : 0}
            aria-pressed={includeArchived}
            onClick={() => {
              setArchiveOverride(!includeArchived);
              setOffset(0);
            }}
          />
        </div>
      )}
      {choosingType ? (
        <fieldset className="workspace-finder-types" aria-label="Result type">
          {[
            ["all", "All results"],
            ["content", "Content"],
            ["settings", "Settings"],
            ["actions", "Navigation and actions"],
            ["reviews", "Reviews"],
          ].map(([value, title]) => (
            <Button
              key={value}
              size="sm"
              variant={filter === value ? "secondary" : "ghost"}
              aria-pressed={filter === value}
              onClick={() => {
                if (!value) return;
                setFilter(value);
                setOffset(0);
                setChoosingType(false);
              }}
            >
              {title}
            </Button>
          ))}
        </fieldset>
      ) : null}
      <div role="status" className="px-2 text-xs text-muted-foreground">
        {local && !query.trim()
          ? workspace === "tasks"
            ? "Search tasks and reminders"
            : workspace === "calendar"
              ? "Search events or enter a date"
              : "Search mail"
          : query.trim() && needsRecords && (!current || records.isPending)
            ? "Searching…"
            : needsRecords && records.isError
              ? local
                ? "Search is unavailable."
                : "Content search is unavailable. Settings and shortcuts still work."
              : needsRecords && records.data?.unavailable?.length
                ? "Some review results are unavailable."
                : query.trim() && !options.length
                  ? "No matches found."
                  : ""}
      </div>
      {needsRecords && records.isError ? (
        <Button variant="ghost" size="sm" onClick={() => void records.refetch()}>
          Retry search
        </Button>
      ) : null}
      <ComboboxList aria-label={`${label} results`}>
        {groups.map((group) => (
          <ComboboxGroup key={group.label} className="workspace-finder-group">
            <ComboboxGroupLabel className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
              {group.label}
            </ComboboxGroupLabel>
            {group.items.map((option) => (
              <ComboboxItem value={option} key={`${option.kind}:${option.id}`}>
                {(() => {
                  const Icon =
                    option.kind === "Settings"
                      ? SettingsIcon
                      : option.kind === "Review"
                        ? ApprovalHandIcon
                        : option.kind === "Action"
                          ? PlusIcon
                          : option.kind === "Navigation"
                            ? ArrowRightIcon
                            : option.kind === "Date"
                              ? CalendarIcon
                              : FileTextIcon;
                  return <Icon aria-hidden="true" />;
                })()}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      data-user-content={
                        !["Settings", "Review", "Action", "Navigation", "Date"].includes(
                          option.kind,
                        ) || undefined
                      }
                      className="truncate font-medium"
                    >
                      {option.title}
                    </span>
                    {option.state ? <Badge variant="secondary">{option.state}</Badge> : null}
                  </div>
                  <span data-user-content className="line-clamp-2 text-xs text-muted-foreground">
                    {option.preview}
                  </span>
                </div>
              </ComboboxItem>
            ))}
          </ComboboxGroup>
        ))}
      </ComboboxList>
      {(offset > 0 ||
        (records.data?.nextOffset !== null && records.data?.nextOffset !== undefined)) &&
      current &&
      needsRecords ? (
        <div className="flex justify-between gap-2 p-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - 20))}
          >
            Previous results
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={records.data?.nextOffset == null}
            onClick={() => setOffset(records.data?.nextOffset ?? 0)}
          >
            More results
          </Button>
        </div>
      ) : null}
    </>
  );
  const searchInput = (
    <ComboboxInput
      ref={registerInput}
      aria-label={label}
      placeholder={local ? `${label}…` : hasGlass() ? "Search" : ""}
      showTrigger={false}
      className="workspace-finder-input page-search w-full rounded-full"
      onClick={() => setOpen(true)}
      maxLength={200}
    >
      <PageSearchIcon />
    </ComboboxInput>
  );
  return (
    <ExpandableSearch
      compact={compact}
      label={label}
      value={query}
      onClear={() => setQuery("")}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    >
      <div className="min-w-0" ref={anchorRef}>
        <Combobox<SearchOption>
          items={orderedOptions}
          filter={null}
          value={null}
          inputValue={query}
          onInputValueChange={(value, details) => {
            setQuery(value);
            if (details.reason === "input-change") setOpen(true);
          }}
          itemToStringLabel={(item) => item?.title ?? ""}
          itemToStringValue={(item) => (item ? `${item.kind}:${item.id}` : "")}
          onValueChange={(item) => {
            if (open && item) select(item);
          }}
          open={open && (!local || compact || !!query.trim())}
          onOpenChange={setOpen}
          autoHighlight
        >
          {compact ? (
            <ComboboxTrigger
              role="button"
              tabIndex={0}
              className="workspace-finder-trigger"
              render={<CompactSearchButton size="icon" variant="secondary" aria-label={label} />}
            >
              <SearchIcon aria-hidden="true" />
            </ComboboxTrigger>
          ) : (
            searchInput
          )}
          <ComboboxContent
            aria-label={compact ? label : undefined}
            anchor={anchorRef}
            collisionPadding={16}
            align="center"
            className="workspace-finder-results max-h-[65dvh] overflow-y-auto"
          >
            {compact ? <div className="p-2">{searchInput}</div> : null}
            {results}
          </ComboboxContent>
        </Combobox>
      </div>
    </ExpandableSearch>
  );
}
