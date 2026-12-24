// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PictureProps } from "../../components/picture";
import { stepsTitle } from "./phone-editor";
import { RitualEditorScreen, RitualsSettingsScreen } from "./settings";
import { stepSummary } from "./step-editor";
import { stepPoints } from "./steps-picture";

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
  header: {} as { title?: string; dismiss?: { label: string; onPress: () => void } },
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
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 34 }) }));
vi.mock("../../components/picture-screen", () => ({
  PictureScreen: ({ picture, children }: PropsWithChildren<{ picture: PictureProps }>) => (
    <main>
      <h1>{picture.title}</h1>
      {picture.art as ReactNode}
      {children}
    </main>
  ),
}));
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
  Stack: {
    Screen: ({ options }: { options: typeof h.header }) => {
      h.header = options;
      return null;
    },
  },
  useLocalSearchParams: () => h.params,
  usePreventRemove: () => () => {},
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-secure-store", () => ({ getItemAsync: async () => "device", setItemAsync: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: vi.fn(), Paths: { cache: "cache" } }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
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
  useTheme: () => ({
    ink: "black",
    secondary: "gray",
    information: "blue",
    surface: "white",
    tasks: "#1d57e8",
    white: "#ffffff",
  }),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/editor-header", () => ({
  editorDismissOptions: (dismiss: object) => ({ dismiss }),
}));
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
  formSaveGap: 12,
  useFormKeyboardOffset: () => 0,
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
    if (!h.lateType && label === "How I answer") h.lateType = onChange;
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
  act(() => pan().onUpdate({ translationY: rows * 64 }));
  act(() => pan().onDeactivate({ translationY: rows * 64, canceled }));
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
it("opens on the ritual's path, its steps and when it starts", async () => {
  render(<RitualEditorScreen />);
  expect(screen.getByRole("heading", { name: "3 steps" })).toBeInTheDocument();
  expect(steps()).toEqual(["Reflect", "Energy", "Tomorrow"]);
  // It is on already, so that and the name wait under More options.
  expect(screen.queryByLabelText("On")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Starts at"), { target: { value: "21:15" } });
  fireEvent.click(screen.getByLabelText("Show on Lock Screen"));
  drag(0, 1);
  expect(steps()).toEqual(["Energy", "Reflect", "Tomorrow"]);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(h.back).toHaveBeenCalled());
  expect(h.save).toHaveBeenCalledWith(
    ritualId,
    expect.objectContaining({
      time: "21:15",
      liveActivity: false,
      enabled: true,
      steps: [definition.steps[1], definition.steps[0], definition.steps[2]],
    }),
  );
});
it("keeps the name, reminder and off switch under More options", async () => {
  render(<RitualEditorScreen />);
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Wind down" } });
  fireEvent.change(screen.getByLabelText("Reminder time (optional)"), {
    target: { value: "20:30" },
  });
  fireEvent.click(screen.getByLabelText("On"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(h.save).toHaveBeenCalledWith(
      ritualId,
      expect.objectContaining({ title: "Wind down", reminderTime: "20:30", enabled: false }),
    ),
  );
});
it("puts the switch on the page while the ritual is off, and opens a new step", () => {
  h.params = { kind: "morning" };
  h.definitions = [];
  render(<RitualEditorScreen />);
  expect(screen.getByRole("heading", { name: "1 step" })).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("On"));
  expect(screen.getByLabelText("On")).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Add step" }));
  expect(screen.getByLabelText("Step name")).toHaveValue("");
  done();
  expect(steps()).toEqual(["Check in", "No name yet"]);
});
it("offers the latest revision after another device saved first", async () => {
  h.save.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "Conflict" }),
  );
  render(<RitualEditorScreen />);
  fireEvent.click(screen.getByLabelText("Show on Lock Screen"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.click(await screen.findByText("Load latest revision and keep draft"));
  await waitFor(() => expect(h.list).toHaveBeenCalled());
});
it("counts only time a timer sets", () => {
  const step = { id: "a", label: "Stretch", kind: "checkbox" } as const;
  expect(stepsTitle([step, { ...step, timerMinutes: 5 }])).toBe("2 steps, at least 5 minutes");
  expect(stepsTitle([{ ...step, timerMinutes: 1 }])).toBe("1 step, at least 1 minute");
});
it("says what a step asks in plain words", () => {
  const step = { id: "a", label: "A", kind: "checkbox" } as const;
  expect(stepSummary(step, true)).toBe("Check it off");
  expect(stepSummary({ ...step, timerMinutes: 5, optional: true, days: [1, 3] }, true)).toBe(
    "Timer, 5 minutes, optional, Mon, Wed",
  );
  expect(stepSummary({ ...step, timerMinutes: 1 }, true)).toBe("Timer, 1 minute");
  expect(stepSummary({ ...step, kind: "short_text", suggest: "today.tasks" }, true)).toBe(
    "Choose from To-do",
  );
  expect(stepSummary({ ...step, type: "show", source: "finances.left_to_spend" }, true)).toBe(
    "Shows: Left to spend and the next bill",
  );
  expect(stepSummary({ ...step, type: "decide", source: "tasks.overdue" } as never, true)).toMatch(
    /^Decide: /,
  );
});
it("spreads the dots from one side to the other, and puts a single one at the top", () => {
  expect(stepPoints(1)).toEqual([{ x: 195, y: 18 }]);
  const [first, middle, last] = stepPoints(3);
  expect(first?.y).toBeCloseTo(last?.y ?? 0);
  expect(middle?.y).toBeLessThan(first?.y ?? 0);
});

it("lists each ritual's time, or Off, under one title with a way back", () => {
  h.definitions = [definition];
  render(<RitualsSettingsScreen />);
  expect(screen.getByRole("button", { name: /Evening.*8:00\sPM$/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Morning.*Off$/ })).toBeVisible();
  expect(screen.queryByText(/abled|configured/)).toBeNull();
  // The header says it; the page doesn't repeat it.
  expect(screen.queryByText("Rituals")).toBeNull();
  expect(h.header.title).toBe("Rituals");
  expect(h.header.dismiss?.label).toBe("Back");
  h.header.dismiss?.onPress();
  expect(h.back).toHaveBeenCalledOnce();
});
