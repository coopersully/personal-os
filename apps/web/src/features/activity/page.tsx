import type { AuditEvent } from "@personal-os/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { type DataColumn, DataTable } from "@/components/data-table";
import {
  DataChoice,
  FilterBar,
  SearchDataControls,
  useDesktopFilters,
} from "@/components/data-view-controls";
import { DataViewEmpty, DataViewLoading, DataViewRecovery } from "@/components/data-view-state";
import { PageSearch, PageSearchHeader } from "@/components/page-search";
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogBody,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";

import { api } from "../../api.js";
import { workspaceSearchFromParams } from "../../components/workspace-search.js";
import { formatRelativeTime } from "../../lib/time-format.js";

type ActivityRecord = { first: AuditEvent; entries: AuditEvent[] };
// The dataset owns one joined search toolbar, including on the legacy route.
export function ActivityTopbarControls() {
  return null;
}
export function ActivityPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = workspaceSearchFromParams(searchParams);
  const [actors, setActors] = useState<string[]>([]);
  const actor = actors[0] ?? "all";
  const [objects, setObjects] = useState<string[]>([]);
  const object = objects[0] ?? "all";
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(0);
  const [opened, setOpened] = useState<ActivityRecord | null>(null);
  const activity = useQuery({ queryFn: () => api.listActivity(100), queryKey: ["activity"] });
  const includesReads = activity.data?.some((entry) => entry.entityType === "disclosure");
  const change =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(0);
    };
  const entries = filterActivityEvents(activity.data ?? [], search).filter(
    (entry) =>
      (actor === "all" || actors.includes(entry.actorType)) &&
      (object === "all" || objects.includes(entry.entityType)),
  );
  const records = Array.from(groupActivityEvents(entries).values())
    .flatMap((entries) => (entries[0] ? [{ first: entries[0], entries }] : []))
    .sort(
      (a, b) => (sort === "newest" ? -1 : 1) * a.first.createdAt.localeCompare(b.first.createdAt),
    );
  const currentPage = Math.min(page, Math.max(0, Math.ceil(records.length / 10) - 1));
  const visible = records.slice(currentPage * 10, currentPage * 10 + 10);
  const columns: DataColumn<ActivityRecord>[] = [
    {
      id: "action",
      label: "Change",
      primary: true,
      width: 220,
      value: (row) => eventTitle(row.first),
      mobileCell: (row) => (
        <span className="flex min-w-0 flex-col">
          <span>{eventTitle(row.first)}</span>
          <span className="text-xs text-muted-foreground">
            {formatRelativeTime(row.first.createdAt)}
          </span>
        </span>
      ),
    },
    { id: "actor", label: "By", width: 90, value: (row) => actorLabel(row.first.actorType) },
    {
      id: "object",
      label: "Object",
      width: 130,
      value: (row) => humanizeAction(row.first.entityType),
    },
    {
      id: "count",
      label: includesReads ? "Count" : "Changes",
      width: 80,
      value: (row) => row.entries.length,
    },
    {
      id: "date",
      label: "When",
      width: 130,
      value: (row) => row.first.createdAt,
      cell: (row) => formatRelativeTime(row.first.createdAt),
      mobileHidden: true,
    },
    {
      id: "request",
      label: "Request",
      defaultHidden: true,
      value: (row) => (row.first.entityType === "disclosure" ? "" : row.first.requestId),
    },
  ];
  const bubbles = useDesktopFilters();
  const bubbleControls = (
    <FilterBar
      collapsed
      filters={[
        {
          id: "actor",
          label: "Changed by",
          active: actor !== "all",
          all: actor === "all",
          control: (
            <DataChoice
              label="Changed by"
              value={actor}
              onChange={(value) => change(setActors)(value === "all" ? [] : [value])}
              multiple={{ values: actors, change: change(setActors) }}
              choices={[
                ["all", "Anyone"],
                ["user", "You"],
                ["agent", "Agents"],
                ["connector", "Connectors"],
                ["system", "System"],
              ]}
            />
          ),
        },
        {
          id: "object",
          label: "Object",
          active: object !== "all",
          all: object === "all",
          control: (
            <DataChoice
              label="Object"
              value={object}
              onChange={(value) => change(setObjects)(value === "all" ? [] : [value])}
              multiple={{ values: objects, change: change(setObjects) }}
              choices={[
                ["all", "All Objects"],
                ...Array.from(new Set((activity.data ?? []).map((e) => e.entityType)))
                  .sort()
                  .map((type) => [type, humanizeAction(type)] as const),
              ]}
            />
          ),
        },
      ]}
    >
      {records.length ? (
        <DataChoice
          label="Sort"
          sorting
          compact
          value={sort}
          onChange={change(setSort)}
          choices={[
            ["newest", "Newest First"],
            ["oldest", "Oldest First"],
          ]}
        />
      ) : null}
    </FilterBar>
  );
  function updateSearch(value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set("q", value);
    else next.delete("q");
    setSearchParams(next, { replace: true });
    setPage(0);
  }
  const field = (
    <PageSearch
      label="Search activity"
      placeholder="Search changes…"
      type="search"
      value={search}
      onChange={(event) => updateSearch(event.target.value)}
      onClear={() => updateSearch("")}
    >
      {!bubbles && <SearchDataControls>{bubbleControls}</SearchDataControls>}
    </PageSearch>
  );
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label="Activity history">
      {bubbles ? (
        <PageSearchHeader label="Activity" search={field} filters={bubbleControls} />
      ) : (
        field
      )}
      <DataViewRecovery
        query={activity}
        title="Couldn’t load activity."
        unavailableLabel="Activity unavailable"
      />
      {activity.isPending ? (
        <DataViewLoading label="Loading activity" />
      ) : activity.data?.length || activity.isSuccess ? (
        records.length ? (
          <>
            <DataTable
              rows={visible}
              columns={columns}
              rowId={(row) => row.first.id}
              rowLabel={(row) =>
                `${eventTitle(row.first)} · ${formatRelativeTime(row.first.createdAt)}`
              }
              onOpen={setOpened}
              storageKey="activity"
              label="Activity entries"
              fileName="activity.csv"
              caption={
                activity.data.length >= 100
                  ? includesReads
                    ? "Search and filters apply to the latest 100 events."
                    : "Latest 100 changes; search and filters apply to these changes."
                  : undefined
              }
            />
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {currentPage * 10 + 1}–{Math.min((currentPage + 1) * 10, records.length)} of{" "}
                {records.length} records
              </span>
              {records.length > 10 ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={(currentPage + 1) * 10 >= records.length}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <DataViewEmpty
            title={(activity.data?.length ?? 0) > 0 ? "No matching activity" : "No activity yet"}
            description={
              (activity.data?.length ?? 0) > 0
                ? "Try a different search or broaden your filters."
                : "Changes made by you, agents, and connected services will appear here."
            }
          >
            {search || actor !== "all" || object !== "all" ? (
              <Button
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete("q");
                  setSearchParams(next);
                  setActors([]);
                  setObjects([]);
                  setPage(0);
                }}
              >
                Show all activity
              </Button>
            ) : null}
          </DataViewEmpty>
        )
      ) : null}
      <Dialog
        open={!!opened}
        onOpenChange={(open) => {
          if (!open) setOpened(null);
        }}
      >
        <DialogContent
          className="flex max-h-[85dvh] flex-col overflow-hidden"
          showCloseButton={false}
        >
          <DialogHeader className="shrink-0">
            <DialogTitle>{opened ? eventTitle(opened.first) : "Activity details"}</DialogTitle>
            <DialogDescription>
              {opened
                ? `${actorLabel(opened.first.actorType)} · ${activityCount(opened)} · ${formatRelativeTime(opened.first.createdAt)}`
                : null}
            </DialogDescription>
          </DialogHeader>
          <ResponsiveDialogBody>
            <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
              {opened?.entries.map((entry) => (
                <section key={entry.id} className="flex min-w-0 flex-col gap-2">
                  <p className="text-sm font-medium">{humanizeAction(entry.entityType)}</p>
                  {entry.entityType === "disclosure" ? (
                    <p className="text-sm">Outcome · {disclosureOutcome(entry)}</p>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground">{changedFields(entry)}</p>
                      <details>
                        <summary className="cursor-pointer text-xs text-muted-foreground">
                          Recorded values
                        </summary>
                        <p className="break-all py-2 text-xs text-muted-foreground">
                          {entry.entityId}
                        </p>
                        {[
                          ["Before", entry.before],
                          ["After", entry.after],
                        ]
                          .filter(([, value]) => value !== null && value !== undefined)
                          .map(([label, value]) => (
                            <div key={String(label)}>
                              <p className="text-xs text-muted-foreground">{String(label)}</p>
                              <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-3 text-xs">
                                {JSON.stringify(value, null, 2)}
                              </pre>
                            </div>
                          ))}
                      </details>
                    </>
                  )}
                </section>
              ))}
            </div>
          </ResponsiveDialogBody>
          <DialogFooter className="shrink-0">
            <Button onClick={() => setOpened(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function activityCount(group: ActivityRecord) {
  const count = group.entries.length;
  if (group.first.entityType === "disclosure")
    return count === 1 ? "1 attempt" : `${count} attempts`;
  return `${count} changes`;
}

// Receipt payloads include private manifests. Only these labels may reach the UI or search.
function disclosureOutcome(entry: AuditEvent) {
  if (entry.entityType !== "disclosure") return null;
  switch (entry.after?.outcome) {
    case "allowed":
      return "Allowed";
    case "denied":
      return "Denied";
    case "failed":
      return "Failed";
    default:
      return "Outcome unknown";
  }
}

function disclosureAction(action: string) {
  switch (action) {
    case "activity.read":
      return "Activity history";
    case "activity.volume":
      return "Activity summary";
    case "finance.balance.export.create":
      return "Balance export";
    case "finance.balance.export.resume":
      return "Resume balance export";
    case "finance.balance.export.retrieve":
      return "Balance download";
    default:
      return "Data access";
  }
}

function eventTitle(entry: AuditEvent) {
  const outcome = disclosureOutcome(entry);
  return outcome ? `${disclosureAction(entry.action)} · ${outcome}` : humanizeAction(entry.action);
}

export function filterActivityEvents(entries: AuditEvent[], search: string): AuditEvent[] {
  const query = search.toLocaleLowerCase();
  if (!query) return entries;
  return entries.filter((entry) =>
    [
      entry.entityType === "disclosure" ? "" : entry.action,
      eventTitle(entry),
      actorLabel(entry.actorType),
      entry.entityType,
    ].some((value) => value.toLocaleLowerCase().includes(query)),
  );
}

function groupActivityEvents(entries: AuditEvent[]): Map<string, AuditEvent[]> {
  return entries.reduce<Map<string, AuditEvent[]>>((groups, entry) => {
    const key = JSON.stringify([
      entry.requestId,
      entry.actorType,
      entry.action,
      disclosureOutcome(entry),
    ]);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
    return groups;
  }, new Map());
}

function actorLabel(actorType: string): string {
  if (actorType === "agent") return "Agent";
  if (actorType === "connector") return "Connector";
  if (actorType === "system") return "System";
  return "You";
}

function humanizeAction(action: string) {
  return action
    .split(".")
    .map((part) => part.replaceAll("_", " "))
    .join(" · ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function changedFields(entry: AuditEvent) {
  const before =
    entry.before && typeof entry.before === "object"
      ? (entry.before as Record<string, unknown>)
      : {};
  const after =
    entry.after && typeof entry.after === "object" ? (entry.after as Record<string, unknown>) : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => key !== "updatedAt" && JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  return keys.length
    ? `Changed: ${keys.map((key) => key.replace(/Id$/, "").replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)).join(", ")}`
    : "No field-level changes recorded.";
}
