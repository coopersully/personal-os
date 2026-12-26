// @vitest-environment jsdom
import {
  readRitualState,
  ritualContentReady,
  ritualDeviceId,
  setRitualExpanded,
  showRitualPreview,
  submitRitualAction,
  submitRitualResponse,
} from "./ritual-bridge.js";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  desktop: vi.fn(),
  current: vi.fn(),
  response: vi.fn(),
  action: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("./bridge.js", () => ({ isDesktop: mocks.desktop }));
vi.mock("../../api.js", () => ({
  api: {
    getCurrentRitual: mocks.current,
    saveRitualResponse: mocks.response,
    recordRitualAction: mocks.action,
  },
}));
const input = {
  requestId: "request",
  expectedRevision: 1,
  deviceId: "mac",
  kind: "skip" as const,
  observedAt: "2026-09-29T12:00:00Z",
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.desktop.mockReturnValue(true);
});
it("hands skip and undo_skip to native in a single invocation without a follow-up ID", async () => {
  const result = { outcome: "applied", state: {} };
  mocks.invoke.mockResolvedValue(result);
  expect(await submitRitualAction("occurrence", input)).toBe(result);
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
  expect(mocks.invoke).toHaveBeenCalledWith("ritual_mutate", {
    path: "/v1/rituals/occurrences/occurrence/actions",
    method: "POST",
    body: input,
  });
  await submitRitualAction("occurrence", { ...input, kind: "undo_skip" });
  expect(mocks.invoke).toHaveBeenLastCalledWith("ritual_mutate", {
    path: "/v1/rituals/occurrences/occurrence/actions",
    method: "POST",
    body: { ...input, kind: "undo_skip" },
  });
});
it("starts presentation only after content readiness and forwards preview completion", async () => {
  await ritualContentReady("preview-current");
  expect(mocks.invoke).toHaveBeenLastCalledWith("ritual_ready", {
    occurrenceId: "preview-current",
  });
  await showRitualPreview(null, true);
  expect(mocks.invoke).toHaveBeenLastCalledWith("ritual_preview", { state: null, completed: true });
  await showRitualPreview(null);
  expect(mocks.invoke).toHaveBeenLastCalledWith("ritual_preview", {
    state: null,
    completed: false,
  });
});

it("answers through the Mac app's shell, or through the API in a browser", async () => {
  const response = { requestId: "request" } as unknown as Parameters<
    typeof submitRitualResponse
  >[2];
  await readRitualState();
  expect(mocks.invoke).toHaveBeenLastCalledWith("ritual_state");
  await submitRitualResponse("occurrence", "step", response);
  expect(mocks.invoke).toHaveBeenLastCalledWith(
    "ritual_mutate",
    expect.objectContaining({ body: response }),
  );
  await setRitualExpanded("occurrence", true);
  expect(mocks.invoke).toHaveBeenLastCalledWith("ritual_set_expanded", {
    occurrenceId: "occurrence",
    expanded: true,
  });
  mocks.invoke.mockClear();
  mocks.desktop.mockReturnValue(false);
  await readRitualState();
  await submitRitualResponse("occurrence", "step", response);
  await submitRitualAction("occurrence", input);
  expect(mocks.current).toHaveBeenCalledOnce();
  expect(mocks.response).toHaveBeenCalledWith("occurrence", "step", response);
  expect(mocks.action).toHaveBeenCalledWith("occurrence", input);
  expect(mocks.invoke).not.toHaveBeenCalled();
});
it("keeps one id for this device", () => {
  localStorage.clear();
  const id = ritualDeviceId();
  expect(id).toMatch(/^[\da-f-]{36}$/);
  expect(ritualDeviceId()).toBe(id);
});
