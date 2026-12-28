import type { MailDraft } from "@personal-os/domain";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { holdSend, sendingTo } from "./held-send";

const h = vi.hoisted(() => ({
  toast: Object.assign(
    vi.fn(() => "held"),
    { success: vi.fn(), dismiss: vi.fn() },
  ),
  leave: undefined as ((state: string) => void) | undefined,
  removed: vi.fn(),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native", () => ({
  AppState: {
    addEventListener: (_: string, listener: (state: string) => void) => {
      h.leave = listener;
      return { remove: h.removed };
    },
  },
}));

const to = [{ name: "Rosa Tran", address: "rosa@example.test" }];
const draft = { id: "draft", to } as unknown as MailDraft;
type Shown = [string, { action: { onClick: () => void } }];
const undo = () => (h.toast.mock.calls.at(-1) as unknown as Shown)[1].action.onClick();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

it("names who a message goes to", () => {
  expect(sendingTo({ to })).toBe("Rosa Tran");
  expect(sendingTo({ to: [...to, { name: null, address: "a@example.test" }] })).toBe(
    "Rosa Tran and 1 more",
  );
  expect(sendingTo({ to: [] })).toBe("");
});

it("sends once, after ten seconds", () => {
  const send = vi.fn(async () => {});
  holdSend(draft, send, () => true);
  vi.advanceTimersByTime(9_999);
  expect(send).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  h.leave?.("background");
  undo();
  expect(send).toHaveBeenCalledTimes(1);
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("sends nothing after Undo, even when the app is left", () => {
  const send = vi.fn(async () => {});
  holdSend(draft, send, () => true);
  undo();
  h.leave?.("background");
  vi.advanceTimersByTime(60_000);
  expect(send).not.toHaveBeenCalled();
  expect(h.toast.success).toHaveBeenCalledWith("Not sent", {
    id: "held",
    action: undefined,
    description: "Your message is in Drafts.",
  });
});

it("sends at once when the app is left, not when it is only covered", () => {
  const send = vi.fn(async () => {});
  holdSend(draft, send, () => true);
  h.leave?.("inactive");
  expect(send).not.toHaveBeenCalled();
  h.leave?.("background");
  expect(send).toHaveBeenCalledTimes(1);
});

it("never sends from a session that has ended", () => {
  const send = vi.fn(async () => {});
  holdSend(draft, send, () => false);
  vi.advanceTimersByTime(10_000);
  expect(send).not.toHaveBeenCalled();
  expect(h.toast.dismiss).toHaveBeenCalledWith("held");
});
