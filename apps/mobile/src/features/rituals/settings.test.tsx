// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RitualEditorScreen } from "./settings";
import { stepSummary, timerChoices } from "./step-editor";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Pan = {
  onActivate: () => void;
  onUpdate: (event: { translationY: number }) => void;
  onDeactivate: (event: { translationY: number; canceled: boolean }) => void;
};
const h = vi.hoisted(() => ({
  pans: [] as Pan[],
  look: vi.fn(),
  save: vi.fn(),
  list: vi.fn(),
  back: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  invalidate: vi.fn(),
  params: { kind: "evening" },
  revision: 2,
  timezone: "America/New_York" as string | undefined,
  definitions: undefined as unknown[] | undefined,
  lateType: undefined as undefined | ((value: string) => void),
  trackers: [] as unknown[],
}));
const ritualId = "22222222-2222-4222-8222-222222222222";
const definition = {
  id: ritualId,
  owner: "today",
  template: "evening",
  title: "Evening",
  enabled: true,
  trigger: "schedule",
  eventKind: null,
  time: "20:00",
  windowEnds: "next_ritual",
  notify: true,
  liveActivity: true,
  timeZone: "UTC",
  revision: 2,
  enabledAt: "2026-11-10T00:00:00Z",
  steps: [
    { id: "step", label: "Reflect", kind: "checkbox" },
    {
      id: "choice",
      label: "Energy",
      kind: "multiple_choice",
      options: ["Low", "High"],
      optional: true,
      days: [1, 3, 5],
    },
    { id: "note", label: "Tomorrow", kind: "short_text" },
  ],
};
vi.mock("./phone-editor", () => ({ PhoneRitualEditor: () => null }));
vi.mock("../appearance/data", () => ({
  useLooks: () => () => ({ icon: null, color: null, description: null }),
  useRecordLook: () => ({ look: {}, drafted: false, saveFor: h.look }),
}));
vi.mock("../appearance/look-editor", () => ({ LookRow: () => null }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner", planningTimezone: h.timezone } },
    session: {
      epoch: () => 1,
      api: () => ({ saveRitual: h.save, listRituals: h.list, listTrackers: vi.fn() }),
    },
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
    queryKey[0] === "trackers"
      ? { data: { trackers: h.trackers } }
      : { data: { rituals: h.definitions ?? [definition] } },
  useQueryClient: () => ({ invalidateQueries: h.invalidate }),
  useInfiniteQuery: () => ({}),
}));
vi.mock("expo-router", () => ({
  router: { back: h.back, push: vi.fn(), canGoBack: () => true },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => h.params,
  usePreventRemove: () => () => {},
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("expo-secure-store", () => ({ getItemAsync: async () => "device", setItemAsync: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: vi.fn(), Paths: { cache: "cache" } }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Switch: ({
    value,
    onValueChange,
    accessibilityLabel,
  }: {
    value: boolean;
    onValueChange: (v: boolean) => void;
    accessibilityLabel: string;
  }) => (
    <input
      type="checkbox"
      aria-label={accessibilityLabel}
      checked={value}
      onChange={(e) => onValueChange(e.target.checked)}
    />
  ),
  Alert: { alert: vi.fn() },
  Share: { share: vi.fn() },
}));
vi.mock("sonner-native", () => ({
  toast: Object.assign(vi.fn(), {
    loading: () => "toast",
    success: h.success,
    error: h.error,
    dismiss: vi.fn(),
  }),
}));
vi.mock("../../theme", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme")>()),
  useTheme: () => ({ ink: "black", secondary: "gray", information: "blue", surface: "white" }),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/editor-header", () => ({ editorDismissOptions: () => ({}) }));
vi.mock("react-native-gesture-handler", () => ({
  usePanGesture: (config: Pan) => config,
  GestureDetector: ({ gesture, children }: { gesture: Pan; children: React.ReactNode }) => {
    h.pans.push(gesture);
    return children;
  },
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/record-row", () => ({ RecordRow: () => null }));
vi.mock("../../components/forms/form-save", () => ({
  FormSaveSpace: () => null,
  FormSave: ({ disabled, onPress }: { disabled: boolean; onPress: () => void }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      Save changes
    </button>
  ),
}));
vi.mock("../../components/forms/enum-choice", () => ({
  EnumChoice: ({
    label,
    options,
    onChange,
    disabled,
  }: {
    label: string;
    disabled?: boolean;
    options: { label: string; value: string }[];
    onChange: (value: string) => void;
  }) => {
    if (!h.lateType && label === "How do you want to do it?") h.lateType = onChange;
    return (
      <div>
        {options.map((option) => (
          <button
            type="button"
            disabled={disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    );
  },
}));
const openStep = (number: number) =>
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Step ${number}, `) }));
const done = () =>
  fireEvent.click(screen.getAllByRole("button", { name: "Done" }).at(-1) as Element);
/** The steps' names, top to bottom. */
const steps = () =>
  screen
    .getAllByRole("button", { name: /^Step \d, / })
    .map((row) => row.getAttribute("aria-label")?.split(", ")[1]);
/** Holds a row and drags it by this many rows, from the detectors the last render made. */
function drag(row: number, rows: number, canceled = false) {
  const pan = () => h.pans.slice(-definition.steps.length)[row] as Pan;
  act(() => pan().onActivate());
  act(() => pan().onUpdate({ translationY: rows * 60 }));
  act(() => pan().onDeactivate({ translationY: rows * 60, canceled }));
}
beforeEach(() => {
  h.pans = [];
  vi.clearAllMocks();
  h.params = { kind: "evening" };
  h.lateType = undefined;
  h.definitions = undefined;
  h.trackers = [];
  h.timezone = "America/New_York";
  h.save.mockResolvedValue(definition);
  h.list.mockResolvedValue({ rituals: [{ ...definition, revision: 3 }] });
});
afterEach(cleanup);
it("saves explicit drafts using profile timezone and displayed revision", async () => {
  render(<RitualEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Evening reflection" } });
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save).toHaveBeenCalledWith(
    ritualId,
    expect.objectContaining({
      owner: "today",
      template: "evening",
      trigger: "schedule",
      title: "Evening reflection",
      expectedRevision: 2,
      timeZone: "America/New_York",
      deviceId: "device",
    }),
  );
});
it("keeps draft after conflict and requires latest revision then explicit retry", async () => {
  h.save.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "Conflict" }),
  );
  render(<RitualEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My evening" } });
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(screen.getByLabelText("Title")).toHaveValue("My evening");
  expect(h.back).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Load latest revision and keep draft"));
  await waitFor(() => expect(h.list).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByText("Save changes")).not.toBeDisabled());
  expect(h.save).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(2));
  expect(h.save).toHaveBeenLastCalledWith(
    ritualId,
    expect.objectContaining({ title: "My evening", expectedRevision: 3 }),
  );
});

it("reorders steps by dragging or from a step's sheet and keeps their identities", async () => {
  render(<RitualEditorScreen />);
  expect(steps()).toEqual(["Reflect", "Energy", "Tomorrow"]);
  drag(0, 2, true);
  expect(steps()).toEqual(["Reflect", "Energy", "Tomorrow"]);
  drag(0, 5);
  expect(steps()).toEqual(["Energy", "Tomorrow", "Reflect"]);
  openStep(1);
  expect(screen.getByRole("button", { name: "Move up" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Move down" }));
  // The sheet stays on the step it was opened for.
  expect(screen.getByLabelText("Step name")).toHaveValue("Energy");
  fireEvent.click(screen.getByRole("button", { name: "Move up" }));
  done();
  expect(steps()).toEqual(["Energy", "Tomorrow", "Reflect"]);
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  // The icon and color belong to the ritual that was just saved.
  expect(h.look).toHaveBeenCalledWith(ritualId);
  expect(h.save).toHaveBeenCalledWith(
    ritualId,
    expect.objectContaining({
      expectedRevision: 2,
      steps: [definition.steps[1], definition.steps[2], definition.steps[0]],
    }),
  );
});
it("says in one line what each step asks or shows", () => {
  const step = { id: "a", label: "A", kind: "checkbox" } as const;
  expect(stepSummary(step)).toBe("Check it off");
  expect(stepSummary({ ...step, timerMinutes: 5, optional: true, days: [1, 3] })).toBe(
    "Timer, 5 minutes, Mon, Wed",
  );
  expect(stepSummary({ ...step, type: "show", source: "finances.left_to_spend" })).toBe(
    "Read: Left to spend and the next bill",
  );
});
it("retains reordered draft on uncertain failure and reuses the unchanged mutation on retry", async () => {
  h.save.mockRejectedValueOnce(new Error("Network interrupted"));
  render(<RitualEditorScreen />);
  drag(1, -1);
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(steps()[0]).toBe("Energy");
  expect(h.back).not.toHaveBeenCalled();
  const attempted = h.save.mock.calls[0]?.[1];
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save.mock.calls[1]?.[0]).toBe(ritualId);
  expect(h.save.mock.calls[1]?.[1]).toBe(attempted);
});
it("does not submit invalid step choices and retains the invalid draft for correction", async () => {
  render(<RitualEditorScreen />);
  openStep(2);
  fireEvent.change(screen.getByLabelText("Choices (one per line)"), {
    target: { value: "Only one choice" },
  });
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(h.save).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Choices (one per line)")).toHaveValue("Only one choice");
  expect(h.back).not.toHaveBeenCalled();
});

it("saves schedule and step configuration edits together without issuing premature writes", async () => {
  render(<RitualEditorScreen />);
  fireEvent.click(screen.getByLabelText("On"));
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "21:00" } });
  fireEvent.change(screen.getByLabelText("Reminder time (optional)"), {
    target: { value: "21:30" },
  });
  openStep(1);
  fireEvent.change(screen.getByLabelText("Step name"), { target: { value: "Energy level" } });
  fireEvent.click(screen.getByText("Enter a number"));
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  fireEvent.click(screen.getByRole("button", { name: "Days, Every day" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Days, Sunday" }));
  done();
  done();
  openStep(3);
  fireEvent.click(screen.getByText("Remove step"));
  // A new step opens at once, ready for its name.
  fireEvent.click(screen.getByText("Add step"));
  fireEvent.change(screen.getByLabelText("Step name"), { target: { value: "Next action" } });
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save).toHaveBeenCalledWith(
    ritualId,
    expect.objectContaining({
      enabled: false,
      time: "21:00",
      reminderTime: "21:30",
      steps: [
        {
          id: "step",
          label: "Energy level",
          kind: "number",
          days: [1, 2, 3, 4, 5, 6],
        },
        definition.steps[1],
        { id: "11111111-1111-4111-8111-111111111111", label: "Next action", kind: "checkbox" },
      ],
    }),
  );
});

it("turns a step into a Show step with one of its sources", async () => {
  render(<RitualEditorScreen />);
  openStep(1);
  fireEvent.click(screen.getByText("Read something"));
  expect(screen.getAllByText("Today at a glance")).toHaveLength(1);
  fireEvent.click(screen.getByText("Left to spend and the next bill"));
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save).toHaveBeenCalledWith(
    ritualId,
    expect.objectContaining({
      steps: expect.arrayContaining([
        expect.objectContaining({
          id: "step",
          kind: "checkbox",
          type: "show",
          source: "finances.left_to_spend",
        }),
      ]),
    }),
  );
});

it("freezes ritual fields and open day choices during save, rejects late native changes and retains the failed draft", async () => {
  let reject: (reason: Error) => void = () => {};
  h.save.mockImplementationOnce(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  render(<RitualEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Submitted ritual" } });
  openStep(1);
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  fireEvent.click(screen.getByRole("button", { name: "Days, Every day" }));
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.save).toHaveBeenCalledOnce());
  for (const label of ["Title", "Time", "Reminder time (optional)", "Step name"])
    expect(screen.getByLabelText(label)).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "Days, Sunday" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Add step" })).toBeDisabled();
  expect(screen.getByText("Remove step").closest("button")).toBeDisabled();
  expect(screen.getByText("Enter a number").closest("button")).toBeDisabled();
  expect(screen.getByRole("button", { name: /^Step 1, / })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Late title" } });
  act(() => h.lateType?.("number"));
  await act(async () => reject(new Error("Offline")));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(screen.getByLabelText("Title")).toHaveValue("Submitted ritual");
  expect(screen.getByLabelText("Title")).not.toBeDisabled();
  done();
  done();
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save.mock.calls[1]?.[1].steps).toEqual(definition.steps);
  expect(h.save.mock.calls[1]?.[1].title).toBe("Submitted ritual");
});

it.each(["morning", "evening"])(
  "configures an absent%s definition from honest native defaults with creation revision0",
  async (kind) => {
    h.params = { kind };
    h.definitions = [];
    render(<RitualEditorScreen />);
    expect(screen.getByLabelText("Title")).toHaveValue(kind === "morning" ? "Morning" : "Evening");
    expect(screen.getByLabelText("Time")).toHaveValue(kind === "morning" ? "08:00" : "20:00");
    expect(screen.getByLabelText("On")).not.toBeChecked();
    expect(steps()).toEqual(["Check in"]);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My check-in" } });
    fireEvent.click(screen.getByText("Save changes"));
    await waitFor(() => expect(h.back).toHaveBeenCalled());
    expect(h.save).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      expect.objectContaining({
        owner: "today",
        template: kind,
        trigger: "schedule",
        windowEnds: "next_ritual",
        notify: true,
        liveActivity: true,
        title: "My check-in",
        expectedRevision: 0,
        enabled: false,
        steps: [expect.objectContaining({ label: "Check in", kind: "checkbox" })],
      }),
    );
  },
);

it("retains an unconfigured ritual draft but blocks persistence when Profile timezone is unavailable", () => {
  h.definitions = [];
  h.timezone = undefined;
  render(<RitualEditorScreen />);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Retained draft" } });
  expect(screen.getByText(/Set a timezone in Profile/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  expect(screen.getByLabelText("Title")).toHaveValue("Retained draft");
  expect(h.save).not.toHaveBeenCalled();
});

const tracker = (id: string, name: string, kind: string, extra: object = {}) => ({
  id,
  name,
  kind,
  unit: kind === "duration" ? "minutes" : null,
  sensitive: false,
  historicalSensitive: false,
  revision: 1,
  archived: false,
  ...extra,
});

it("sets everything one way of doing a step needs, and clears what another way left", async () => {
  render(<RitualEditorScreen />);
  openStep(1);
  fireEvent.click(screen.getByText("Time it"));
  fireEvent.click(screen.getByText("10 min"));
  done();
  openStep(2);
  // Choosing the way it already has keeps its choices.
  fireEvent.click(screen.getByText("Choose one"));
  expect(screen.getByLabelText("Choices (one per line)")).toHaveValue("LowHigh");
  fireEvent.click(screen.getByText("Rate it"));
  done();
  openStep(3);
  fireEvent.click(screen.getByText("Pick from To-do"));
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  const [timed, rated, picked] = h.save.mock.calls[0]?.[1].steps ?? [];
  expect(timed).toEqual({ id: "step", label: "Reflect", kind: "checkbox", timerMinutes: 10 });
  expect(rated).toMatchObject({ id: "choice", kind: "number", suggest: "rating" });
  expect(rated.options).toBeUndefined();
  expect(picked).toMatchObject({ id: "note", kind: "short_text", suggest: "today.tasks" });
  expect(stepSummary({ id: "a", label: "A", kind: "time" })).toBe("Enter a time");
  expect(stepSummary({ id: "a", label: "A", kind: "date" })).toBe("Enter a date");
  expect(timerChoices(7).map(({ label }) => label)).toContain("7 min");
  expect(timerChoices().filter(({ value }) => value === "5")).toHaveLength(1);
});

it("links a checkbox step to a yes/no tracker and offers no archived or private tracker", async () => {
  h.trackers = [
    tracker("33333333-3333-4333-8333-333333333333", "Stretched", "yes_no"),
    tracker("44444444-4444-4444-8444-444444444444", "Walk", "duration"),
    tracker("55555555-5555-4555-8555-555555555555", "Old habit", "yes_no", { archived: true }),
    tracker("66666666-6666-4666-8666-666666666666", "Low days", "yes_no", { sensitive: true }),
  ];
  render(<RitualEditorScreen />);
  openStep(1);
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  expect(screen.queryByText("Walk (minutes)")).toBeNull();
  expect(screen.queryByText("Old habit")).toBeNull();
  expect(screen.queryByText("Low days")).toBeNull();
  fireEvent.click(screen.getByText("Stretched"));
  expect(screen.getByText(/Each confirmed answer is logged once/)).toBeTruthy();
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save.mock.calls[0]?.[1].steps[0]).toMatchObject({
    id: "step",
    trackerId: "33333333-3333-4333-8333-333333333333",
  });
});
it("identifies missing Time and clears it on correction while the reminder stays optional", async () => {
  render(<RitualEditorScreen />);
  const field = screen.getByLabelText("Time");
  fireEvent.change(field, { target: { value: "" } });
  fireEvent.click(screen.getByText("Save changes"));
  expect(screen.getByText(/Time is required/)).toBeVisible();
  expect(field).toHaveFocus();
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "08:15" } });
  expect(screen.queryByText(/Time is required/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Reminder time (optional)"), { target: { value: "" } });
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() =>
    expect(h.save).toHaveBeenCalledWith(ritualId, expect.objectContaining({ time: "08:15" })),
  );
});
