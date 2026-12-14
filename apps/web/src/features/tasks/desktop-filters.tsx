import type { TaskList, TaskProject } from "@personal-os/domain";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  choiceFilter,
  FilterBubble,
  FilterBubbles,
  type FilterControl,
} from "@/components/data-view-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { dateTimeLocalToIso, toDateTimeLocal } from "./page";
import { datePresets, identifyPreset, presetBounds } from "./task-filter-presets";
import { WorkspaceSort } from "./workspace-controls";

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
  const value =
    start || end
      ? identifyPreset({ after: start, before: end }, timeZone)
      : (params.get(mode) ?? "any");
  const name =
    options.find(([key]) => key === value)?.[1] ??
    datePresets.find((p) => p.value === value)?.label;
  function apply(value: string, from = "", to = "") {
    update({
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
        <div className="grid grid-cols-2 gap-1">
          {options.map(([id, text]) => (
            <Button
              key={id}
              size="sm"
              variant={value === id ? "secondary" : "ghost"}
              onClick={() => apply(id)}
            >
              {text}
            </Button>
          ))}
          {datePresets
            .filter((preset) => preset.value !== "custom")
            .map(({ value: id, label: text }) => (
              <Button
                key={id}
                size="sm"
                variant={value === id ? "secondary" : "ghost"}
                onClick={() => {
                  const range = presetBounds(id, timeZone);
                  apply("", range.after, range.before);
                }}
              >
                {text}
              </Button>
            ))}
        </div>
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
          <Input name="tag" aria-label="Tag" placeholder="Tag" defaultValue={value} />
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
  const global = !!params.get("view");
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
    const label = prefix === "due" ? "Deadline" : "Reserved time";
    const active = !!(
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
              .filter((p) => !list || p.listId === list)
              .map((r) => [r.id, r.name] as const),
          ],
          (project) => update({ project }),
        ),
      );
    }
  }
  return (
    <WorkspaceHeaderControls label="Task filters" placement="filters">
      <FilterBubbles filters={filters}>
        <WorkspaceSort params={params} routeParams={route} />
      </FilterBubbles>
    </WorkspaceHeaderControls>
  );
}
