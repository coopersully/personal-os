import React from "react";
import {
  ReminderItem,
  ReminderItemCompletion,
  ReminderItemContent,
  ReminderItemDue,
  ReminderItemTitle,
} from "@/components/reminder-item";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ItemGroup } from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ProjectConflictDialog } from "@/features/tasks/project-conflict-dialog";

function PatternCard({ title, children }) {
  return (
    <Card size="sm">
      {title && (
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
      )}
      <CardContent className="flex flex-col items-start gap-2">{children}</CardContent>
    </Card>
  );
}
function DataRow({ label, value }) {
  return (
    <dl className="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
      <dt>{label}</dt>
      <dd className="text-muted-foreground">{value}</dd>
    </dl>
  );
}
function ConflictExample() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>complete project</Button>
      {open && (
        <ProjectConflictDialog
          close={() => setOpen(false)}
          onResolve={() => setOpen(false)}
          pending={false}
          lists={[]}
          projects={[]}
          conflict={{
            openContentCounts: { tasks: 3 },
            resolutions: ["complete_open_tasks", "cancel_open_tasks"],
          }}
        />
      )}
    </>
  );
}
function ExampleField({ label, value, multiline = false, type = "text" }) {
  const id = React.useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {multiline ? (
        <Textarea id={id} defaultValue={value} />
      ) : (
        <Input id={id} type={type} defaultValue={value} />
      )}
    </Field>
  );
}
function ExampleChoice({ label, options }) {
  const id = React.useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect id={id}>
        {options.map((option) => (
          <NativeSelectOption key={option}>{option}</NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}
function Evidence({ label, children }) {
  return (
    <Collapsible className="w-full">
      <CollapsibleTrigger asChild>
        <Button size="sm" variant="secondary">
          {label}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export const workspaceSpecimens = {
  "workspace-tasks-reminder": () => (
    <ItemGroup>
      <ReminderItem>
        <ReminderItemCompletion>
          <Checkbox aria-label="Complete take the bread out" />
        </ReminderItemCompletion>
        <ReminderItemContent>
          <ReminderItemTitle>take the bread out</ReminderItemTitle>
          <ReminderItemDue>4:20 pm</ReminderItemDue>
        </ReminderItemContent>
      </ReminderItem>
    </ItemGroup>
  ),
  "workspace-tasks-editor": () => (
    <FieldGroup>
      <ExampleField label="Task name" value="return library books" />
      <ExampleChoice label="List" options={["Personal", "Studio"]} />
      <ExampleField label="Due date" type="date" value="2026-12-05" />
    </FieldGroup>
  ),
  "workspace-tasks-container": () => (
    <PatternCard title="studio weekend">
      <DataRow label="project" value="printmaking" />
      <DataRow label="list" value="supplies" />
      <DataRow label="open tasks" value="4" />
    </PatternCard>
  ),
  "workspace-tasks-filters": () => (
    <FieldGroup>
      <ExampleChoice label="Sort by" options={["Relevant date", "Priority", "Title A–Z"]} />
      <ExampleChoice label="Group by" options={["Date", "List", "Project", "None"]} />
    </FieldGroup>
  ),
  "workspace-tasks-conflict": ConflictExample,
  "workspace-tasks-navigation": () => (
    <PatternCard title="Lists">
      <Evidence label="Studio supplies">
        <p>Printmaking</p>
      </Evidence>
      <Evidence label="Personal">
        <p>Weekend plans</p>
      </Evidence>
    </PatternCard>
  ),
  "workspace-tasks-list-editor": () => (
    <FieldGroup>
      <ExampleField label="Name" value="Studio supplies" />
      <ExampleField label="Description" multiline value="Materials for the next session." />
    </FieldGroup>
  ),
  "workspace-today-commitment": () => (
    <PatternCard title="return library books">
      <Badge variant="secondary">personal tasks</Badge>
      <DataRow label="due" value="today" />
    </PatternCard>
  ),
};
