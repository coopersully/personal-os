// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CurrentRitualScreen } from "./current";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  save: vi.fn(),
  action: vi.fn(),
  set: vi.fn(),
  refetch: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  back: vi.fn(),
  sound: { play: vi.fn() },
  reducedMotion: true,
  reelOffsets: [] as number[],
  numberStep: false,
}));
const occurrence = {
  id: "today",
  revision: 2,
  status: "pending",
  dueAt: "2000-01-01T00:00:00Z",
  expiresAt: "2099-01-01T00:00:00Z",
  snoozedUntil: null,
  timeZone: "UTC",
  responses: [],
  definition: {
    title: "Morning",
    steps: [{ id: "water", label: "Drink water", kind: "checkbox" }],
  },
};
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: {
      epoch: () => 1,
      api: () => ({
        getCurrentRitual: vi.fn(),
        saveRitualResponse: h.save,
        recordRitualAction: h.action,
      }),
    },
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      current: h.numberStep
        ? {
            ...occurrence,
            definition: {
              ...occurrence.definition,
              steps: [{ id: "pages", label: "Pages read", kind: "number" }],
            },
          }
        : occurrence,
    },
    isSuccess: true,
    refetch: h.refetch,
  }),
  useQueryClient: () => ({ setQueryData: h.set }),
}));
vi.mock("react-native-svg", () => ({ default: () => null, Circle: () => null }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Easing: { bezier: () => (fraction: number) => fraction },
    View: (
      props: React.ComponentProps<typeof native.View> & {
        style?: { transform?: { translateY: number }[] };
      },
    ) => {
      const offset = props.style?.transform?.[0]?.translateY;
      if (typeof offset === "number") h.reelOffsets.push(offset);
      return <native.View {...props} />;
    },
  };
});
vi.mock("../../theme", () => ({
  useTheme: () => ({ ink: "black", secondary: "gray" }),
  radius: { panel: 18 },
  spacing: { page: 20, xl: 24, xxl: 32, sm: 8, lg: 16 },
}));
vi.mock("expo-constants", () => ({ default: { executionEnvironment: "standalone" } }));
vi.mock("../briefing/sky-context", () => ({
  TodaySkyProvider: ({ children }: React.PropsWithChildren) => children,
  useTodaySky: () => ({
    sky: { topColor: "#fff", ink: "#000", secondary: "#555" },
    label: "Time-based sky",
  }),
}));
vi.mock("../briefing/today-hero", () => ({ TodayHeroBackdrop: () => null }));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock("../../components/floating-add", () => ({
  FloatingAction: ({
    label,
    disabled,
    onPress,
  }: {
    label: string;
    disabled: boolean;
    onPress: () => void;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: { canGoBack: () => true, back: h.back },
  useNavigation: () => ({ isFocused: () => true }),
}));
vi.mock("./completion-sound", () => ({ useCompletionSound: () => h.sound }));
vi.mock("react-native-reanimated", () => ({
  useReducedMotion: () => h.reducedMotion,
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("../../components/sheet-header", () => ({ SheetHeader: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/forms/enum-choice", () => ({ EnumChoice: () => null }));
vi.mock("../../components/forms/planning-picker", () => ({ PlanningPicker: () => null }));
vi.mock("../goals/controls", () => ({
  ReadState: () => null,
  Section: () => null,
  Field: () => null,
  Action: ({
    children,
    onPress,
    disabled,
  }: {
    children: React.ReactNode;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button disabled={disabled} onClick={onPress} type="button">
      {children}
    </button>
  ),
}));
vi.mock("sonner-native", () => ({
  toast: { loading: () => "toast", success: h.success, error: h.error, dismiss: vi.fn() },
}));
beforeEach(() => {
  vi.clearAllMocks();
  h.numberStep = false;
  h.reducedMotion = true;
  h.reelOffsets.length = 0;
  h.action.mockResolvedValue({ outcome: "applied", state: { current: null, streakCount: 10 } });
  h.save.mockResolvedValue({
    current: { ...occurrence, responses: [{ stepId: "water", submitted: true, value: true }] },
  });
});
afterEach(cleanup);
it("publishes only confirmed answers to the shared activity cache", async () => {
  render(<CurrentRitualScreen />);
  expect(screen.queryByRole("button", { name: "Finish ritual" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Drink water" }));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Ritual finished", { id: "toast" }));
  expect(screen.getByText("days in a row")).toBeTruthy();
  expect(h.sound.play).toHaveBeenCalledOnce();
  await waitFor(() => expect(h.back).toHaveBeenCalledOnce(), { timeout: 1500 });
  expect(h.action).toHaveBeenCalledWith("today", expect.objectContaining({ kind: "complete" }));
  expect(h.save).toHaveBeenCalledWith(
    "today",
    "water",
    expect.objectContaining({ expectedRevision: 2, submitted: true, value: true }),
  );
  expect(h.set).toHaveBeenCalledWith(
    ["personal-rituals", "owner", "current"],
    await h.save.mock.results[0].value,
  );
});
it("keeps failed steps visible and retries the exact request without optimistic lock-screen removal", async () => {
  h.save.mockRejectedValueOnce(new Error("Offline"));
  render(<CurrentRitualScreen />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Drink water" }));
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Offline", { id: "toast" }));
  expect(h.set).not.toHaveBeenCalled();
  expect(screen.queryByText("Offline")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Drink water" }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(2));
  expect(h.save.mock.calls[1]).toEqual(h.save.mock.calls[0]);
});

it("saves a typed answer only after submitting it from the task sheet", async () => {
  h.numberStep = true;
  h.save.mockResolvedValue({ current: null });
  render(<CurrentRitualScreen />);
  expect(screen.queryByRole("textbox", { name: "Pages read" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Pages read, Number" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Pages read" }), {
    target: { value: "12" },
  });
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Submit answer" }));
  await waitFor(() =>
    expect(h.save).toHaveBeenCalledWith(
      "today",
      "pages",
      expect.objectContaining({ value: "12", submitted: true }),
    ),
  );
});

it("moves the streak digits through an intermediate frame and reaches the final count", async () => {
  h.reducedMotion = false;
  render(<CurrentRitualScreen />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Drink water" }));
  await waitFor(() => expect(h.reelOffsets).toContain(-56));
  expect(h.reelOffsets.some((offset) => offset < 0 && offset > -56)).toBe(true);
  expect(h.back).not.toHaveBeenCalled();
});
