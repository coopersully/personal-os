// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { KnowledgeRecord } from "@personal-os/domain";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MemoryWorkspace, memoryClaimFields, RecordEditor } from "./record-editor";

const id = "22222222-2222-4222-8222-222222222222";

function setup(record?: KnowledgeRecord) {
  const onSave = vi.fn();
  const onInvalid = vi.fn();
  const editor = (next?: KnowledgeRecord) => (
    <RecordEditor
      {...(next ? { record: next } : {})}
      disabled={false}
      onSave={onSave}
      onInvalid={onInvalid}
      footer={<button type="button">Cancel</button>}
    />
  );
  const { rerender } = render(editor(record));
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save memory" }));
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
  return {
    onSave,
    onInvalid,
    save,
    fill,
    rerender: (next: KnowledgeRecord) => rerender(editor(next)),
  };
}

const preference: KnowledgeRecord = {
  id,
  author: { actorId: id, actorType: "user" },
  requiredReadScopes: [],
  validFrom: null,
  validUntil: null,
  reviewAt: null,
  schemaVersion: 1,
  content: {
    kind: "preference",
    value: { subject: "owner", key: "style", value: { type: "string", value: "concise" } },
  },
  scope: { workspace: null },
  sensitivity: "standard",
  purposes: [],
  confidence: 0,
  status: "active",
  revision: 3,
  sources: [],
  relatedRecordIds: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  origin: "stated",
  acceptance: null,
  claimKey: null,
  conflictRecordIds: [],
  proposalTargetId: null,
  evidenceAvailable: true,
  ownerHeld: true,
  agentAccess: "allowed",
  core: false,
  tags: ["communication"],
  lastConfirmedAt: null,
  supersededBy: null,
  trashedAt: null,
  trashGroupId: null,
};

it("saves typed values as yes or no and whole numbers", () => {
  const { onSave, save, fill } = setup();
  fill("Fact", "has_car");
  fill("Value type", "boolean");
  fill("Value", "false");
  fill("Tags", "transport");
  save();
  expect(onSave).toHaveBeenLastCalledWith(
    expect.objectContaining({
      content: {
        kind: "fact",
        value: { subject: "owner", predicate: "has_car", value: { type: "boolean", value: false } },
      },
    }),
  );
  fill("Value type", "integer");
  fill("Value", "3");
  save();
  expect(onSave).toHaveBeenLastCalledWith(
    expect.objectContaining({
      content: expect.objectContaining({
        value: expect.objectContaining({ value: { type: "integer", value: 3 } }),
      }),
    }),
  );
  fill("Value type", "date");
  expect(screen.getByLabelText("Value", { exact: true })).toHaveAttribute("type", "date");
});

it("marks invalid content fields and leaves evidence off an inference", () => {
  const { onSave, onInvalid, save, fill } = setup();
  fill("Memory type", "inference");
  save();
  expect(onInvalid).toHaveBeenCalledOnce();
  expect(screen.getAllByText("Enter a valid value.").length).toBeGreaterThan(0);
  expect(onSave).not.toHaveBeenCalled();
  fill("Subject", "owner");
  fill("Proposition", "Prefers mornings");
  fill("Uncertainty", "Only two weeks of data");
  fill("Review condition", "Ask after a month");
  fill("Tags", "routine");
  save();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ evidence: [] }));
});

it("asks to shorten content over the size limit", () => {
  const { onInvalid, save, fill } = setup();
  fill("Memory type", "inference");
  for (const label of ["Subject", "Proposition", "Uncertainty", "Review condition"])
    fill(label, "x".repeat(2048));
  fill("Tags", "car");
  save();
  expect(screen.getByText("Reduce the size of this memory.")).toBeVisible();
  expect(onInvalid).toHaveBeenCalled();
  // The size correction is announced by the control that receives focus.
  const type = screen.getByLabelText("Memory type", { exact: true });
  expect(type).toHaveFocus();
  expect(type).toHaveAttribute("aria-invalid", "true");
  expect(type).toHaveAccessibleDescription("Reduce the size of this memory.");
});

it("lists a decision's evidence with its claim fields", () => {
  expect(
    memoryClaimFields({
      kind: "decision",
      value: { subject: "Car", option: "Sell", reason: "Unused", evidenceIds: [id] },
    }),
  ).toContainEqual(["Evidence IDs", id]);
  expect(memoryClaimFields({ kind: "goal", value: { goalId: id } })).toEqual([
    ["Type", "Goal"],
    ["Goal ID", id],
  ]);
});

it("revises a routine and keeps unchanged tags out of the revision", () => {
  const routine: KnowledgeRecord = {
    id,
    author: { actorId: id, actorType: "user" },
    requiredReadScopes: [],
    validFrom: null,
    validUntil: null,
    reviewAt: null,
    schemaVersion: 1,
    content: {
      kind: "routine",
      value: {
        subject: "Gym",
        recurrence: "Mondays",
        classification: "stated",
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2027-01-01T00:00:00.000Z",
      },
    },
    scope: { workspace: null },
    sensitivity: "standard",
    purposes: [],
    confidence: 0,
    status: "active",
    revision: 2,
    sources: [],
    relatedRecordIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    origin: "stated",
    acceptance: null,
    claimKey: null,
    conflictRecordIds: [],
    proposalTargetId: null,
    evidenceAvailable: true,
    ownerHeld: true,
    agentAccess: "allowed",
    core: false,
    tags: ["health"],
    lastConfirmedAt: null,
    supersededBy: null,
    trashedAt: null,
    trashGroupId: null,
  };
  const { onSave, save, fill } = setup(routine);
  expect(screen.queryByRole("checkbox", { name: "Load at session start" })).not.toBeInTheDocument();
  fill("Recurrence", "Mondays and Thursdays");
  fill("Origin", "observed");
  save();
  const [input] = onSave.mock.lastCall ?? [];
  expect(input).toMatchObject({ action: "revise", expectedRevision: 2 });
  expect(input).not.toHaveProperty("tags");
  expect(input.content.value).toMatchObject({
    recurrence: "Mondays and Thursdays",
    classification: "observed",
  });
});

it("flags a value that does not match its type", () => {
  const { onSave, save, fill } = setup();
  fill("Fact", "age");
  fill("Value type", "integer");
  fill("Value", "abc");
  fill("Tags", "profile");
  save();
  expect(screen.getByLabelText("Value", { exact: true })).toHaveAttribute("aria-invalid", "true");
  expect(onSave).not.toHaveBeenCalled();
});

it("rejects a fractional whole number that rounds to an integer", () => {
  const { onSave, save, fill } = setup();
  fill("Fact", "age");
  fill("Value type", "integer");
  fill("Value", "1.0000000000000001");
  fill("Tags", "profile");
  save();
  expect(screen.getByLabelText("Value", { exact: true })).toHaveAttribute("aria-invalid", "true");
  expect(onSave).not.toHaveBeenCalled();
  fill("Value", " -3 ");
  save();
  expect(onSave).toHaveBeenLastCalledWith(
    expect.objectContaining({
      content: expect.objectContaining({
        value: expect.objectContaining({ value: { type: "integer", value: -3 } }),
      }),
    }),
  );
});

it("keeps an edited tag draft across reviews even when a revision matches it", () => {
  const { onSave, save, fill, rerender } = setup(preference);
  fill("Tags", "home");
  // The first reviewed revision happens to carry the same tags as the draft.
  rerender({ ...preference, revision: 4, tags: ["home"] });
  rerender({ ...preference, revision: 5, tags: ["travel"] });
  expect(screen.getByLabelText("Tags", { exact: true })).toHaveValue("home");
  save();
  expect(onSave).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedRevision: 5, tags: ["home"] }),
  );
});

it("follows the latest tags while the person has not edited them", () => {
  const { save, fill, onSave, rerender } = setup(preference);
  fill("Value", "detailed");
  rerender({ ...preference, revision: 4, tags: ["communication", "travel"] });
  expect(screen.getByLabelText("Tags", { exact: true })).toHaveValue("communication, travel");
  save();
  expect(onSave.mock.lastCall?.[0]).not.toHaveProperty("tags");
});

it("states the tag requirement before entry and clears an error once corrected", () => {
  const { onSave, save, fill } = setup();
  const tags = screen.getByLabelText("Tags", { exact: true });
  expect(tags).toHaveAccessibleDescription("Add 1 to 8 tags, separated by commas.");
  fill("Fact", "age");
  fill("Value type", "integer");
  fill("Value", "abc");
  save();
  const value = screen.getByLabelText("Value", { exact: true });
  // Two invalid fields: a focused summary links to each, and both fields are marked.
  const summary = screen.getByRole("region", { name: "Fix these fields to save" });
  expect(summary).toHaveFocus();
  expect(
    within(summary)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Value: Enter a valid value.", "Tags: Enter 1 to 8 tags, separated by commas."]);
  fireEvent.click(within(summary).getByRole("link", { name: /^Value:/ }));
  expect(value).toHaveFocus();
  expect(value).toHaveAttribute("aria-invalid", "true");
  expect(tags).toHaveAttribute("aria-invalid", "true");
  // Fields that were valid at submit stay unmarked while edited.
  fill("Fact", "");
  expect(screen.getByLabelText("Fact", { exact: true })).toHaveAttribute("aria-invalid", "false");
  fill("Fact", "age");
  fill("Value", "3");
  expect(value).toHaveAttribute("aria-invalid", "false");
  expect(screen.queryByText("Enter a valid value.")).not.toBeInTheDocument();
  fill("Tags", "profile");
  expect(tags).toHaveAttribute("aria-invalid", "false");
  expect(screen.queryByText("Enter 1 to 8 tags, separated by commas.")).not.toBeInTheDocument();
  save();
  expect(onSave).toHaveBeenCalledOnce();
});

it("focuses the tags when they are the only invalid field", () => {
  const { onSave, save, fill } = setup();
  fill("Fact", "age");
  fill("Value", "forty");
  save();
  expect(screen.getByLabelText("Tags", { exact: true })).toHaveFocus();
  expect(onSave).not.toHaveBeenCalled();
});

it("keeps the Tags error when only the memory type changes", () => {
  const { save, fill } = setup();
  fill("Fact", "age");
  fill("Value", "40");
  save();
  const tags = screen.getByLabelText("Tags", { exact: true });
  expect(tags).toHaveAttribute("aria-invalid", "true");
  fill("Memory type", "preference");
  expect(tags).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText("Enter 1 to 8 tags, separated by commas.")).toBeVisible();
  fill("Tags", "profile");
  expect(tags).toHaveAttribute("aria-invalid", "false");
});

it("shows and focuses a summary when the only invalid field is outside the viewport", () => {
  const { onSave, save, fill } = setup();
  fill("Fact", "age");
  fill("Value", "forty");
  const tags = screen.getByLabelText("Tags", { exact: true });
  const below = window.innerHeight + 100;
  vi.spyOn(tags, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: below, width: 200, height: 32 }),
  );
  save();
  const summary = screen.getByRole("region", { name: "Fix this field to save" });
  expect(summary).toHaveFocus();
  expect(
    within(summary)
      .getAllByRole("link")
      .map((link) => link.textContent),
  ).toEqual(["Tags: Enter 1 to 8 tags, separated by commas."]);
  fireEvent.click(within(summary).getByRole("link", { name: /^Tags:/ }));
  expect(tags).toHaveFocus();
  expect(tags).toHaveAttribute("aria-invalid", "true");
  expect(onSave).not.toHaveBeenCalled();
});

function workspaceEditor(record: KnowledgeRecord) {
  const onSave = vi.fn();
  const onInvalid = vi.fn();
  render(
    <MemoryWorkspace
      record={record}
      disabled={false}
      onSave={onSave}
      onInvalid={onInvalid}
      footer={<button type="button">Cancel</button>}
    />,
  );
  const select = screen.getByLabelText("Workspace");
  const form = select.closest("form") as HTMLFormElement;
  return { onSave, onInvalid, select, form };
}

it("restricts an every-workspace memory and ignores an unchanged submission", () => {
  const { onSave, select, form } = workspaceEditor(preference);
  expect(screen.getByRole("button", { name: "Save workspace" })).toBeDisabled();
  fireEvent.submit(form);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: "mail" } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({
      action: "restrict",
      recordId: id,
      expectedRevision: 3,
      workspace: "mail",
    }),
  );
});

it("widens a restricted memory back to every workspace", () => {
  const { onSave, select } = workspaceEditor({ ...preference, scope: { workspace: "mail" } });
  fireEvent.change(select, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ action: "widen", workspace: null }),
  );
});

it("reports an invalid workspace change instead of saving it", () => {
  const { onSave, onInvalid, select } = workspaceEditor({
    ...preference,
    scope: { workspace: "mail" },
    revision: 0,
  });
  fireEvent.change(select, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  expect(onInvalid).toHaveBeenCalledOnce();
  expect(onSave).not.toHaveBeenCalled();
});

it("saves a new memory with the uses the person kept checked", () => {
  const { onSave, save, fill } = setup();
  fill("Fact", "city");
  fill("Value", "Austin");
  fill("Tags", "home");
  fireEvent.click(screen.getByRole("checkbox", { name: "Planning" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Review" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Planning" }));
  save();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ purposes: ["review"] }));
});

it("saves a new sensitive memory and explains it cannot load at session start", () => {
  const { onSave, save, fill } = setup();
  fill("Fact", "clinic");
  fill("Value", "Downtown");
  fill("Tags", "health");
  fireEvent.click(screen.getByRole("checkbox", { name: /sensitive/i }));
  expect(screen.getByText("Sensitive memories never load at session start.")).toBeVisible();
  save();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ sensitivity: "sensitive" }));
});

it("does not save an unchanged revision", () => {
  const { onSave, onInvalid } = setup(preference);
  const form = screen.getByRole("button", { name: "Save memory" }).closest("form");
  fireEvent.submit(form as HTMLFormElement);
  expect(onSave).not.toHaveBeenCalled();
  expect(onInvalid).not.toHaveBeenCalled();
});

it("keeps a decision's evidence when revising the same kind of memory", () => {
  const { onSave, save, fill } = setup({
    ...preference,
    content: {
      kind: "decision",
      value: { subject: "Car", option: "Sell", reason: "Unused", evidenceIds: [id] },
    },
  });
  fill("Reason", "Rarely used");
  save();
  expect(onSave.mock.lastCall?.[0].content).toEqual({
    kind: "decision",
    value: { subject: "Car", option: "Sell", reason: "Rarely used", evidenceIds: [id] },
  });
});
