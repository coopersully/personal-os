import type { TaskList, TaskProject } from "@personal-os/domain";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  choiceFilter,
  FilterBubble,
  FilterBubbles,
  type FilterControl,
} from "@/components/data-view-controls";
import { FilterOptions, setChoices } from "@/components/filter-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { dateTimeLocalToIso, toDateTimeLocal } from "./page";
import { datePresets, identifyPreset, presetBounds } from "./task-filter-presets";
import { WorkspaceGrouping, WorkspaceSort } from "./workspace-controls";
import { isTaskResultView } from "./workspace-query";

type Update = (values: Record<string, string>) => void;

function TaskTimeFilter({
  params,
  timeZone,
  update,
  prefix,
  label,
  active,
}: {
  params: URLSearchParams;
  timeZone: string;
  update: Update;
  prefix: "due" | "scheduled";
  label: string;
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const deadline = prefix === "due";
  const mode = deadline ? "due" : "reserved";
  const after = `${prefix}After`,
    before = `${prefix}Before`;
  const start = params.get(after) ?? "",
    end = params.get(before) ?? "";
  const options: [string, string][] = deadline
    ? [
        ["none", "No deadline"],
        ["dated", "Has a deadline"],
        ["overdue", "Overdue"],
      ]
    : [
        ["none", "Not reserved"],
        ["scheduled", "Has reserved time"],
      ];
  const today = deadline && params.get("view") === "today";
  const value =
    start || end
      ? identifyPreset({ after: start, before: end }, timeZone)
      : (params.get(mode) ?? (today ? "today" : "any"));
  const name =
    options.find(([key]) => key === value)?.[1] ??
    datePresets.find((p) => p.value === value)?.label;
  function apply(value: string, from = "", to = "") {
    update({
      ...(today ? { view: "all" } : {}),
      [mode]: deadline ? value : from || to ? "scheduled" : value,
      [after]: from,
      [before]: to,
    });
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterBubble label={label} active={active}>
          {name}
        </FilterBubble>
      </PopoverTrigger>
      <PopoverContent align="start" className="grid gap-2">
        <FilterOptions
          label={label}
          selected={[value]}
          choices={[
            ...datePresets
              .filter((p) => p.value !== "custom")
              .map((p) => [p.value, p.label] as const),
            ...options,
          ]}
          choose={(id) => {
            if (today && id === "today") {
              update({ due: "", dueAfter: "", dueBefore: "" });
              setOpen(false);
              return;
            }
            const preset = datePresets.find((p) => p.value === id);
            if (preset && preset.value !== "custom") {
              const range = presetBounds(preset.value, timeZone);
              apply("", range.after, range.before);
            } else apply(id);
          }}
        />
        <form
          className="grid gap-2 text-xs"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const from = String(data.get("from") ?? ""),
              to = String(data.get("to") ?? "");
            const through = event.currentTarget.elements.namedItem("to") as HTMLInputElement;
            if (from && to && from > to) {
              through.setCustomValidity("Choose an end after the start.");
              through.reportValidity();
              return;
            }
            apply(
              "",
              from ? dateTimeLocalToIso(from, timeZone) : "",
              to ? dateTimeLocalToIso(to, timeZone) : "",
            );
          }}
          onInput={(event) => {
            const through = event.currentTarget.elements.namedItem("to") as HTMLInputElement;
            through.setCustomValidity("");
          }}
        >
          <label htmlFor={after}>
            From
            <Input
              id={after}
              name="from"
              type="datetime-local"
              defaultValue={toDateTimeLocal(start, timeZone)}
            />
          </label>
          <label htmlFor={before}>
            Through
            <Input
              id={before}
              name="to"
              type="datetime-local"
              defaultValue={toDateTimeLocal(end, timeZone)}
            />
          </label>
          <span>{timeZone}</span>
          <Button type="submit" size="sm">
            Apply range
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function TagFilter({ value, update }: { value: string; update: Update }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterBubble active={!!value} label="Tag">
          {value}
        </FilterBubble>
      </PopoverTrigger>
      <PopoverContent align="start">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update({ tag: String(new FormData(event.currentTarget).get("tag") ?? "").trim() });
            setOpen(false);
          }}
        >
          <Input name="tag" aria-label="Tag" placeholder="Search tags…" defaultValue={value} />
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => {
              update({ tag: "" });
              setOpen(false);
            }}
          >
            Clear
          </Button>
          <Button type="submit" size="sm">
            Apply
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function DesktopTaskFilters({
  params,
  timeZone,
  lists,
  projects,
}: {
  params: URLSearchParams;
  timeZone: string;
  lists: TaskList[];
  projects: TaskProject[];
}) {
  const [route, setParams] = useSearchParams();
  const update: Update = (values) => {
    const next = new URLSearchParams(route);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete("task");
    next.delete("reminder");
    setParams(next);
  };
  const multiple = (key: string) => ({
    values: params.getAll(key),
    change: (values: string[]) => {
      const next = new URLSearchParams(route);
      setChoices(next, key, values);
      if (key === "list") next.delete("project");
      next.delete("task");
      next.delete("reminder");
      setParams(next);
    },
  });
  const global = isTaskResultView(params.get("view"));
  const history = params.get("view") === "history";
  const statusDefault = history || params.get("view") === "trash" ? "all" : "open";
  const filters: FilterControl[] = [];
  if (global)
    filters.push(
      choiceFilter(
        "kind",
        "Type",
        params.get("kind") ?? "",
        [
          ["", "Tasks & reminders"],
          ["task", "Tasks"],
          ["reminder", "Reminders"],
        ],
        (kind) =>
          update(
            kind === "reminder"
              ? {
                  kind,
                  list: "",
                  project: "",
                  tag: "",
                  reserved: "",
                  scheduledAfter: "",
                  scheduledBefore: "",
                }
              : { kind },
          ),
      ),
    );
  filters.push(
    choiceFilter(
      "status",
      "Status",
      params.get("status") ?? statusDefault,
      history
        ? [
            ["all", "All history"],
            ["completed", "Completed"],
            ["cancelled", "Cancelled tasks"],
            ["archived", "Archived context"],
          ]
        : [
            ["open", "Open"],
            ["open_and_completed", "Open & completed"],
            ["all", "All statuses"],
            ["completed", "Completed"],
            ["cancelled", "Cancelled tasks"],
          ],
      (status) => update({ status }),
      statusDefault,
    ),
  );
  const reminders = params.get("kind") === "reminder";
  for (const prefix of ["due", "scheduled"] as const) {
    if (reminders && prefix === "scheduled") continue;
    const label =
      prefix === "due" ? (params.get("view") === "today" ? "Date" : "Due date") : "Reserved time";
    const active = !!(
      (prefix === "due" && params.get("view") === "today") ||
      params.get(prefix === "due" ? "due" : "reserved") ||
      params.get(`${prefix}After`) ||
      params.get(`${prefix}Before`)
    );
    filters.push({
      id: prefix,
      label,
      active,
      control: <TaskTimeFilter {...{ params, timeZone, update, prefix, label, active }} />,
    });
  }
  filters.push(
    choiceFilter(
      "priority",
      "Priority",
      params.get("priority") ?? "",
      [
        ["", "Any priority"],
        ["high", "High"],
        ["medium", "Medium"],
        ["low", "Low"],
      ],
      (priority) => update({ priority }),
      "",
      multiple("priority"),
    ),
  );
  if (!reminders) {
    const tag = params.get("tag") ?? "";
    filters.push({
      id: "tag",
      label: "Tag",
      active: !!tag,
      control: <TagFilter value={tag} update={update} />,
    });
    if (global) {
      const list = params.get("list") ?? "";
      filters.push(
        choiceFilter(
          "list",
          "List",
          list,
          [["", "Any list"], ...lists.map((r) => [r.id, r.name] as const)],
          (list) => update({ list, project: "" }),
          "",
          multiple("list"),
        ),
      );
      filters.push(
        choiceFilter(
          "project",
          "Project",
          params.get("project") ?? "",
          [
            ["", "Any project"],
            ...projects
              .filter((p) => !list || params.getAll("list").includes(p.listId))
              .map((r) => [r.id, r.name] as const),
          ],
          (project) => update({ project }),
          "",
          multiple("project"),
        ),
      );
    }
  }
  return (
    <WorkspaceHeaderControls label="Task filters" placement="filters">
      <FilterBubbles filters={filters}>
        <WorkspaceGrouping params={params} routeParams={route} />
        <WorkspaceSort params={params} routeParams={route} />
      </FilterBubbles>
    </WorkspaceHeaderControls>
  );
}
