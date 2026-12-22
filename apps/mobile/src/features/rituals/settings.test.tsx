// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RitualEditorScreen, timerChoices } from "./settings";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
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
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/record-row", () => ({ RecordRow: () => null }));
vi.mock("../../components/forms/form-save", () => ({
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
    if (!h.lateType && label === "Step type") h.lateType = onChange;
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
beforeEach(() => {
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

it("reorders steps in the draft and saves stable identities with their configuration", async () => {
  render(<RitualEditorScreen />);
  expect(screen.getByRole("button", { name: "Move step 1 up" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Move step 3 down" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Move step 1 down" }));
  expect(screen.getByLabelText("Step 1")).toHaveValue("Energy");
  expect(screen.getByLabelText("Step 2")).toHaveValue("Reflect");
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Move step 3 up" }));
  expect(screen.getByLabelText("Step 2")).toHaveValue("Tomorrow");
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save).toHaveBeenCalledWith(
    ritualId,
    expect.objectContaining({
      expectedRevision: 2,
      steps: [definition.steps[1], definition.steps[2], definition.steps[0]],
    }),
  );
});
it("retains reordered draft on uncertain failure and reuses the unchanged mutation on retry", async () => {
  h.save.mockRejectedValueOnce(new Error("Network interrupted"));
  render(<RitualEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Move step 2 up" }));
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(screen.getByLabelText("Step 1")).toHaveValue("Energy");
  expect(h.back).not.toHaveBeenCalled();
  const attempted = h.save.mock.calls[0]?.[1];
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save.mock.calls[1]?.[0]).toBe(ritualId);
  expect(h.save.mock.calls[1]?.[1]).toBe(attempted);
});
it("does not submit invalid step choices and retains the invalid draft for correction", async () => {
  render(<RitualEditorScreen />);
  fireEvent.change(screen.getByLabelText("Step 2 options (one per line)"), {
    target: { value: "Only one choice" },
  });
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(h.save).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Step 2 options (one per line)")).toHaveValue("Only one choice");
  expect(h.back).not.toHaveBeenCalled();
});

it("saves schedule and step configuration edits together without issuing premature writes", async () => {
  render(<RitualEditorScreen />);
  fireEvent.click(screen.getByLabelText("Enabled"));
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "21:00" } });
  fireEvent.change(screen.getByLabelText("Reminder time (optional)"), {
    target: { value: "21:30" },
  });
  fireEvent.change(screen.getByLabelText("Step 1"), { target: { value: "Energy level" } });
  fireEvent.click(screen.getAllByText("Number")[0]);
  fireEvent.click(screen.getByLabelText("Step 1 optional"));
  fireEvent.click(screen.getByRole("button", { name: "Step 1 days, Every day" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Step 1 days, Sunday" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getAllByText("Remove step")[2]);
  fireEvent.click(screen.getByText("Add step"));
  fireEvent.change(screen.getByLabelText("Step 3"), { target: { value: "Next action" } });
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
          optional: true,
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
  fireEvent.click(screen.getAllByText("Show")[0]);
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
  fireEvent.click(screen.getByRole("button", { name: "Step 1 days, Every day" }));
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.save).toHaveBeenCalledOnce());
  for (const label of [
    "Title",
    "Time",
    "Reminder time (optional)",
    "Step 1",
    "Step 2 options (one per line)",
  ])
    expect(screen.getByLabelText(label)).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "Step 1 days, Sunday" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Add step" })).toBeDisabled();
  expect(
    screen.getAllByText("Remove step").every((button) => button.closest("button")?.disabled),
  ).toBe(true);
  expect(screen.getAllByText("Number").every((button) => button.closest("button")?.disabled)).toBe(
    true,
  );
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Late title" } });
  act(() => h.lateType?.("number"));
  await act(async () => reject(new Error("Offline")));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  expect(screen.getByLabelText("Title")).toHaveValue("Submitted ritual");
  expect(screen.getByLabelText("Title")).not.toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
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
    expect(screen.getByLabelText("Enabled")).not.toBeChecked();
    expect(screen.getByLabelText("Step 1")).toHaveValue("Check in");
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

it("gives a checkbox step a timer, and lets a typed step pick from today’s tasks", async () => {
  render(<RitualEditorScreen />);
  fireEvent.click(screen.getByText("5 min"));
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save.mock.calls[0]?.[1].steps[0]).toMatchObject({ kind: "checkbox", timerMinutes: 5 });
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
