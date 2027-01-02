// @vitest-environment jsdom
import { colorRoles } from "@personal-os/design-tokens/native";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren, Ref } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { lastAnnouncement } from "../../components/feedback-store";
import { setMotionStill } from "../../components/motion";
import { type DecisionResult, DecisionStack, type StackDecision } from "./decision-stack";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  type Gesture = { dx: number; dy: number; vx?: number };
  type Handlers = Record<string, (event: unknown, gesture: Gesture) => unknown>;
  return {
    ...native,
    useColorScheme: () => h.scheme,
    Pressable: (props: Parameters<typeof native.Pressable>[0]) => (
      // biome-ignore lint/a11y/noStaticElementInteractions: the touch the native button reports.
      <div
        style={props.style as { backgroundColor?: string }}
        onMouseDown={(props as { onPressIn?: () => void }).onPressIn}
      >
        <native.Pressable {...props} />
      </div>
    ),
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => h.reduceMotion,
      addEventListener: () => ({ remove: () => {} }),
      sendAccessibilityEvent: h.focus,
      announceForAccessibility: h.done,
    },
    Animated: {
      ...native.Animated,
      View: ({
        children,
        swipe,
        testID,
      }: PropsWithChildren<{ swipe?: (dx: number, vx?: number) => void; testID?: string }>) => (
        <div data-testid={testID}>
          {children}
          {swipe && (
            <>
              <button type="button" onClick={() => swipe(5)}>
                Short swipe
              </button>
              <button type="button" onClick={() => swipe(120)}>
                Swipe right
              </button>
              <button type="button" onClick={() => swipe(-120)}>
                Swipe left
              </button>
              <button type="button" onClick={() => swipe(40, 0.9)}>
                Flick right
              </button>
              <button type="button" onClick={() => swipe(120, -0.9)}>
                Swipe right and back
              </button>
            </>
          )}
        </div>
      ),
      spring: () => ({ start: h.spring }),
      timing: () => ({ start: h.animate, stop: h.stop }),
      sequence: () => ({ start: () => {}, stop: () => {} }),
      delay: () => ({}),
    },
    PanResponder: {
      create: (handlers: Handlers) => ({
        panHandlers: {
          swipe: (dx: number, vx = 0) => {
            const gesture = { dx, dy: 0, vx };
            if (!handlers.onMoveShouldSetPanResponder?.({}, gesture)) return;
            handlers.onPanResponderMove?.({}, gesture);
            handlers.onPanResponderRelease?.({}, gesture);
          },
          terminate: () => handlers.onPanResponderTerminate?.({}, { dx: 0, dy: 0 }),
        },
      }),
    },
    // VoiceOver's custom actions become buttons so a test can invoke them by name.
    Text: ({
      ref,
      children,
      style,
      accessibilityRole,
      accessibilityActions,
      onAccessibilityAction,
    }: PropsWithChildren<{
      ref?: Ref<HTMLSpanElement>;
      style?: { color?: string };
      accessibilityRole?: string;
      accessibilityActions?: { name: string; label: string }[];
      onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
    }>) => (
      <span ref={ref} style={style} role={accessibilityRole === "header" ? "heading" : undefined}>
        {children}
        {accessibilityActions?.map((action) => (
          <button
            key={action.name}
            type="button"
            aria-label={`Action ${action.label}`}
            onClick={() => onAccessibilityAction?.({ nativeEvent: { actionName: action.name } })}
          />
        ))}
      </span>
    ),
  };
});
vi.mock("../../components/icons", () => ({ Icon: () => null }));
const h = vi.hoisted(() => ({
  scheme: "light" as "light" | "dark",
  reduceMotion: true,
  spring: vi.fn(),
  focus: vi.fn(),
  stop: vi.fn(),
  done: vi.fn(),
  animate: vi.fn((done: (result: { finished: boolean }) => void) => done({ finished: true })),
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn((_title: string, _options?: Record<string, unknown>) => "toast-1"),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
afterEach(() => {
  h.scheme = "light";
  h.reduceMotion = true;
  cleanup();
  vi.clearAllMocks();
});

const card = (n: number, extra: Partial<StackDecision> = {}): StackDecision => ({
  key: `finances:${n}:1`,
  workspace: "finances",
  question: `Use Groceries ${n}?`,
  detail: `Market ${n} · $22.00`,
  reason: `Every Market charge ${n} was groceries`,
  yesLabel: "Yes",
  noLabel: "No",
  ...extra,
});
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const inlineResults = /Saving decision|Category accepted|Couldn’t confirm|changed|undone/i;

it("answers the top card with Yes and No buttons and counts the cards waiting behind it", async () => {
  const decide = vi.fn(
    async (_card: StackDecision, side: "yes" | "no"): Promise<DecisionResult> => ({
      outcome: "applied",
      title: side === "yes" ? "Category accepted" : "Proposal declined",
    }),
  );
  render(<DecisionStack decisions={[card(1), card(2), card(3)]} decide={decide} />);
  expect(screen.getByText("Use Groceries 1?")).toBeVisible();
  expect(screen.getByText("Every Market charge 1 was groceries")).toBeVisible();
  expect(screen.getByText("3 left")).toBeVisible();
  // The next card is drawn whole under this one, but nothing on it can be read or pressed yet.
  expect(within(screen.getByTestId("next-decision")).getByText("Use Groceries 2?")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Use Groceries 2?" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Yes: Use Groceries 2?" })).toBeNull();

  fireEvent.click(button("Yes: Use Groceries 1?"));
  expect(decide).toHaveBeenCalledWith(card(1), "yes");
  await screen.findByRole("heading", { name: "Use Groceries 2?" });
  expect(h.toast.loading).toHaveBeenCalledWith("Saving decision…");
  expect(h.toast.success).toHaveBeenCalledWith("Category accepted", { id: "toast-1" });
  expect(screen.getByText("2 left")).toBeVisible();

  fireEvent.click(button("No: Use Groceries 2?"));
  expect(decide).toHaveBeenLastCalledWith(card(2), "no");
  await screen.findByText("Use Groceries 3?");
  expect(h.toast.success).toHaveBeenLastCalledWith("Proposal declined", { id: "toast-1" });
  expect(screen.queryByText(/\d left/)).toBeNull();
  expect(screen.queryByText(inlineResults)).toBeNull();
});

it("offers Yes and No as VoiceOver actions and withholds Yes while it can't be honored", async () => {
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Proposal declined" }),
  );
  const view = render(
    <DecisionStack
      decisions={[card(1, { yesLabel: "Accept", noLabel: "Decline" })]}
      decide={decide}
    />,
  );
  fireEvent.click(button("Action Accept"));
  expect(decide).toHaveBeenCalledWith(expect.objectContaining({ key: "finances:1:1" }), "yes");
  await waitFor(() => expect(screen.queryByText("Use Groceries 1?")).toBeNull());
  view.unmount();

  decide.mockClear();
  render(<DecisionStack decisions={[card(4, { canYes: false })]} decide={decide} />);
  expect(screen.queryByRole("button", { name: "Action Yes" })).toBeNull();
  expect(button("Yes: Use Groceries 4?")).toBeDisabled();
  fireEvent.click(button("Action No"));
  expect(decide).toHaveBeenCalledWith(expect.objectContaining({ key: "finances:4:1" }), "no");
});

it("offers Undo only with a real inverse, calls it once, and brings the card back", async () => {
  const undo = vi.fn(async () => "undone" as const);
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Rule enabled", undo }),
  );
  render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  fireEvent.click(button("Yes: Use Groceries 1?"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "Rule enabled",
      expect.objectContaining({
        id: "toast-1",
        action: expect.objectContaining({ label: "Undo" }),
      }),
    ),
  );
  expect(screen.queryByText("Use Groceries 1?")).toBeNull();
  const action = h.toast.success.mock.calls[0]?.[1]?.action as { onClick: () => void };
  act(() => {
    action.onClick();
    action.onClick();
  });
  await screen.findByText("Use Groceries 1?");
  expect(undo).toHaveBeenCalledTimes(1);
  expect(lastAnnouncement().text).toBe("Change undone");
  expect(screen.queryByText(inlineResults)).toBeNull();
});

it("keeps the card answered when the server refuses the Undo", async () => {
  const undo = vi.fn(async () => "refused" as const);
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Proposal declined", undo }),
  );
  render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  fireEvent.click(button("No: Use Groceries 1?"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "Proposal declined",
      expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }),
    ),
  );
  const action = h.toast.success.mock.calls[0]?.[1]?.action as { onClick: () => void };
  act(() => action.onClick());
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith(
      "This change couldn’t be undone. Nothing was changed.",
      expect.anything(),
    ),
  );
  expect(undo).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Use Groceries 1?")).toBeNull();
  expect(screen.queryByText(inlineResults)).toBeNull();
});

it("shows no Undo for a result without an inverse", async () => {
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Schedule updated" }),
  );
  render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  fireEvent.click(button("No: Use Groceries 1?"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Schedule updated", { id: "toast-1" }),
  );
});

it("returns the card with one Sonner error when the answer fails or isn't confirmed", async () => {
  const decide = vi
    .fn<() => Promise<DecisionResult>>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ outcome: "unconfirmed" });
  render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  fireEvent.click(button("Yes: Use Groceries 1?"));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm this decision. You can retry.", {
    id: "toast-1",
  });
  expect(screen.getByText("Use Groceries 1?")).toBeVisible();
  await waitFor(() => expect(button("Yes: Use Groceries 1?")).toBeEnabled());
  fireEvent.click(button("Yes: Use Groceries 1?"));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
  expect(screen.getByText("Use Groceries 1?")).toBeVisible();
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(screen.queryByText(inlineResults)).toBeNull();
});

it("explains missing access once without offering a blind retry", async () => {
  const decide = vi.fn<() => Promise<DecisionResult>>().mockResolvedValue({ outcome: "denied" });
  render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  fireEvent.click(button("Yes: Use Groceries 1?"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith("Decision access required", {
      id: "toast-1",
      description: "Check your signed-in account and workspace permissions.",
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(screen.queryByText(/Decision access required|workspace permissions/)).toBeNull();
});

it("reports a changed decision as info and drops the toast when the account changed", async () => {
  const decide = vi
    .fn<() => Promise<DecisionResult>>()
    .mockResolvedValueOnce({ outcome: "stale" })
    .mockResolvedValueOnce({ outcome: "abandoned" });
  render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  fireEvent.click(button("No: Use Groceries 1?"));
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith("The decision changed. Check the latest proposal.", {
      id: "toast-1",
    }),
  );
  await waitFor(() => expect(button("No: Use Groceries 1?")).toBeEnabled());
  fireEvent.click(button("No: Use Groceries 1?"));
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1"));
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("renders nothing without a decision", () => {
  const { container } = render(<DecisionStack decisions={[]} decide={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});

it.each([
  ["with motion", false],
  ["with Reduce Motion", true],
])("answers by swipe %s and springs back a short or refused swipe", async (_name, reduce) => {
  h.reduceMotion = reduce;
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Proposal declined" }),
  );
  render(<DecisionStack decisions={[card(1, { canYes: false }), card(2)]} decide={decide} />);
  // Let the Reduce Motion read settle before swiping.
  await act(async () => {});
  fireEvent.click(button("Short swipe"));
  fireEvent.click(button("Swipe right"));
  expect(decide).not.toHaveBeenCalled();
  expect(h.spring).toHaveBeenCalledTimes(reduce ? 0 : 1);
  fireEvent.click(button("Swipe left"));
  expect(decide).toHaveBeenCalledWith(expect.objectContaining({ key: "finances:1:1" }), "no");
  await screen.findByText("Use Groceries 2?");
  fireEvent.click(button("Swipe right"));
  expect(decide).toHaveBeenLastCalledWith(expect.objectContaining({ key: "finances:2:1" }), "yes");
  await waitFor(() => expect(screen.queryByText("Use Groceries 2?")).toBeNull());
});

it("ignores a swipe that finishes after its target was superseded", async () => {
  h.reduceMotion = false;
  let complete = () => {};
  h.animate.mockImplementationOnce((done) => {
    complete = () => done({ finished: true });
  });
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Saved" }),
  );
  const view = render(<DecisionStack decisions={[card(1), card(2)]} decide={decide} />);
  await act(async () => {});
  fireEvent.click(button("Swipe right"));
  expect(h.animate).toHaveBeenCalledTimes(1);
  view.rerender(
    <DecisionStack decisions={[card(1, { key: "finances:1:2" }), card(2)]} decide={decide} />,
  );
  await act(async () => complete());
  expect(decide).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
  fireEvent.click(button("Yes: Use Groceries 1?"));
  await waitFor(() =>
    expect(decide).toHaveBeenCalledWith(expect.objectContaining({ key: "finances:1:2" }), "yes"),
  );
});

it.each(["light", "dark"] as const)(
  "uses each workspace's solid fill with white text in %s mode",
  (scheme) => {
    h.scheme = scheme;
    const roles = colorRoles[scheme];
    const view = render(<DecisionStack decisions={[]} decide={vi.fn()} />);
    for (const [workspace, fill] of [
      ["tasks", roles.workspaceFillTasks],
      ["calendar", roles.workspaceFillCalendar],
      ["mail", roles.workspaceFillMail],
      ["finances", roles.workspaceFillFinances],
    ] as const) {
      view.rerender(<DecisionStack decisions={[card(1, { workspace })]} decide={vi.fn()} />);
      expect(button("Yes: Use Groceries 1?").parentElement).toHaveStyle({ backgroundColor: fill });
      expect(within(button("Yes: Use Groceries 1?")).getByText("Yes")).toHaveStyle({
        color: "#ffffff",
      });
    }
  },
);

it.each([true, false])(
  "compares the presented terms when a delayed swipe completes (changed %s)",
  async (changed) => {
    h.reduceMotion = false;
    let complete = () => {};
    h.animate.mockImplementationOnce((done) => {
      complete = () => done({ finished: true });
    });
    const decide = vi.fn(
      async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Saved" }),
    );
    const view = render(<DecisionStack decisions={[card(1)]} decide={decide} />);
    await act(async () => {});
    fireEvent.click(button("Swipe right"));
    view.rerender(
      <DecisionStack
        decisions={[card(1, changed ? { detail: "Market 1 · $250.00" } : {})]}
        decide={decide}
      />,
    );
    await act(async () => complete());
    expect(decide).toHaveBeenCalledTimes(changed ? 0 : 1);
  },
);

it("draws a question no workspace owns in ink, under the name of who asks", () => {
  render(
    <DecisionStack
      decisions={[card(1, { from: { label: "From a chat", icon: "comment" }, helper: "Tasks" })]}
      decide={vi.fn()}
    />,
  );
  expect(screen.getByText("From a chat · Tasks")).toBeVisible();
  expect(screen.queryByText(/Finances/)).toBeNull();
  const yes = button("Yes: Use Groceries 1?");
  const roles = colorRoles.light;
  expect(yes.parentElement).toHaveStyle({ backgroundColor: roles.foreground });
  expect(within(button("Yes: Use Groceries 1?")).getByText("Yes")).toHaveStyle({
    color: roles.canvas,
  });
});
it("answers a button at once, and keeps the next card coming when a refresh follows", async () => {
  h.reduceMotion = false;
  h.animate.mockImplementation(() => {});
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Saved" }),
  );
  const view = render(<DecisionStack decisions={[card(1), card(2)]} decide={decide} />);
  await act(async () => {});
  // The card's way out is still playing, and the answer is already on its way.
  fireEvent.click(button("Yes: Use Groceries 1?"));
  fireEvent.click(button("Yes: Use Groceries 1?"));
  expect(decide).toHaveBeenCalledOnce();
  expect(screen.getByRole("heading", { name: "Use Groceries 1?" })).toBeVisible();
  await act(async () => h.animate.mock.calls[0]?.[0]({ finished: true }));
  await screen.findByRole("heading", { name: "Use Groceries 2?" });
  // It was already in sight under the first, so nothing brings it forward a second time.
  const started = h.animate.mock.calls.length;
  // Owners rebuild their decisions on every render; the card that is coming forward keeps going.
  view.rerender(<DecisionStack decisions={[card(1), card(2)]} decide={decide} />);
  expect(h.animate).toHaveBeenCalledTimes(started);
  expect(h.stop).not.toHaveBeenCalled();
  // A stack that empties and fills again still answers.
  view.rerender(<DecisionStack decisions={[]} decide={decide} />);
  view.rerender(<DecisionStack decisions={[card(3)]} decide={decide} />);
  fireEvent.click(button("No: Use Groceries 3?"));
  expect(decide).toHaveBeenLastCalledWith(expect.objectContaining({ key: "finances:3:1" }), "no");
  await act(async () => h.animate.mock.calls.at(-1)?.[0]({ finished: true }));
  expect(screen.queryByText("Use Groceries 3?")).toBeNull();
  h.animate.mockImplementation((done) => done({ finished: true }));
});

it("moves VoiceOver to the next question after an answer, and only then", async () => {
  const decide = vi
    .fn<() => Promise<DecisionResult>>()
    .mockResolvedValueOnce({ outcome: "unconfirmed" })
    .mockResolvedValue({ outcome: "applied", title: "Saved" });
  const view = render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  // An answer from the test before this one may still count as just given.
  h.focus.mockClear();
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  // It came back, and it is the one to read.
  h.focus.mockClear();
  view.rerender(<DecisionStack decisions={[card(1), card(2)]} decide={decide} />);
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  expect(h.focus).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ textContent: "Use Groceries 2?" }),
    "focus",
  );
  // A refresh that brings another question never takes the person's place on the page.
  view.rerender(<DecisionStack decisions={[card(3)]} decide={decide} />);
  await screen.findByText("Use Groceries 3?");
  expect(h.focus).toHaveBeenCalledOnce();
});

it("asks again when the owner took the question away and later brings it back", async () => {
  let finish: (result: DecisionResult) => void = () => undefined;
  const decide = () => new Promise<DecisionResult>((resolve) => (finish = resolve));
  const view = render(<DecisionStack decisions={[card(1, { quiet: true })]} decide={decide} />);
  fireEvent.click(button("Yes: Use Groceries 1?"));
  view.rerender(<DecisionStack decisions={[]} decide={decide} />);
  await act(async () => finish({ outcome: "applied", title: "Saved" }));
  view.rerender(<DecisionStack decisions={[card(1, { quiet: true })]} decide={decide} />);
  expect(await screen.findByText("Use Groceries 1?")).toBeVisible();
  // A quiet question leaves the report to its owner.
  expect(h.toast.loading).not.toHaveBeenCalled();
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("counts questions another owner asks next, and settles a swiped card that opens something", async () => {
  h.reduceMotion = false;
  const decide = vi.fn(async (): Promise<DecisionResult> => ({ outcome: "abandoned" }));
  render(
    <DecisionStack
      decisions={[card(1, { still: true })]}
      behind={[
        { key: "a", workspace: "mail" },
        { key: "b", workspace: "tasks" },
      ]}
      decide={decide}
      enters
    />,
  );
  expect(screen.getByText("3 left")).toBeVisible();
  await act(async () => {});
  await act(async () => fireEvent.click(button("Swipe right")));
  expect(decide).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ still: true }), "yes");
  // It never leaves: it goes back to its place while what it opened comes up.
  expect(h.animate).not.toHaveBeenCalled();
  expect(h.spring).toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Use Groceries 1?" })).toBeVisible();
});

it("answers a short quick flick, and leaves a card that is pulled back again", async () => {
  h.reduceMotion = false;
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Saved" }),
  );
  render(<DecisionStack decisions={[card(1), card(2)]} decide={decide} />);
  await act(async () => {});
  fireEvent.click(button("Swipe right and back"));
  expect(decide).not.toHaveBeenCalled();
  expect(h.spring).toHaveBeenCalledOnce();
  await act(async () => fireEvent.click(button("Flick right")));
  expect(decide).toHaveBeenCalledExactlyOnceWith(card(1), "yes");
});

it("holds a card back on the side that has no answer", async () => {
  h.reduceMotion = false;
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Saved" }),
  );
  render(<DecisionStack decisions={[card(1, { noLabel: null })]} decide={decide} />);
  await act(async () => {});
  fireEvent.click(button("Swipe left"));
  expect(decide).not.toHaveBeenCalled();
  expect(h.spring).toHaveBeenCalledOnce();
});

it("moves VoiceOver on when the next question belongs to another stack", async () => {
  const decide = async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Saved" });
  const view = render(<DecisionStack key="one" decisions={[card(1)]} decide={decide} />);
  h.focus.mockClear();
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  view.rerender(<DecisionStack key="two" decisions={[card(2)]} decide={decide} />);
  expect(h.focus).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ textContent: "Use Groceries 2?" }),
    "focus",
  );
});

it("gives the server's own reason when a question can't be answered any more", async () => {
  const decide = async (): Promise<DecisionResult> => ({ outcome: "refused", title: "Expired." });
  render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  expect(h.toast.info).toHaveBeenCalledWith("Expired.", { id: "toast-1" });
  expect(button("Yes: Use Groceries 1?")).toBeEnabled();
});

it("says what an answer leaves alone, and offers no second button for one answer", () => {
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Done" }),
  );
  const effect = "Keeping it changes nothing.";
  const view = render(
    <DecisionStack
      decisions={[
        card(1, { yesLabel: "Remove task", noLabel: "Keep task", effect, destructive: true }),
      ]}
      decide={decide}
    />,
  );
  expect(screen.getByText(effect)).toBeVisible();
  const color = (name: RegExp) => button(name).parentElement?.style.backgroundColor;
  const red = color(/^Remove task:/);
  view.rerender(
    <DecisionStack decisions={[card(2, { yesLabel: "Send it", noLabel: null })]} decide={decide} />,
  );
  expect(screen.queryByText(effect)).toBeNull();
  expect(red).toBeTruthy();
  expect(color(/^Send it:/)).not.toBe(red);
  expect(screen.getAllByRole("button", { name: /: Use Groceries 2\?$/ })).toHaveLength(1);
});

it("shows another owner's next question under its last card", () => {
  const decide = vi.fn(
    async (): Promise<DecisionResult> => ({ outcome: "applied", title: "Done" }),
  );
  const next = card(2, { workspace: "mail", question: "Let Pat in?" });
  render(
    <DecisionStack
      decisions={[card(1)]}
      behind={[{ key: next.key, workspace: "mail", face: next }]}
      decide={decide}
    />,
  );
  expect(within(screen.getByTestId("next-decision")).getByText("Let Pat in?")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Let Pat in?" })).toBeNull();
});

const held = () => {
  const settle: ((result: DecisionResult) => void)[] = [];
  return {
    settle,
    decide: vi.fn(
      (_: StackDecision, _side: "yes" | "no") =>
        new Promise<DecisionResult>((resolve) => settle.push(resolve)),
    ),
  };
};
const applied: DecisionResult = { outcome: "applied", title: "Saved" };

it("lets the next card be answered while the one before it is still being saved", async () => {
  const { decide, settle } = held();
  render(<DecisionStack decisions={[card(1), card(2), card(3)]} decide={decide} />);
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  await act(async () => fireEvent.click(button("No: Use Groceries 2?")));
  expect(screen.getByRole("heading", { name: "Use Groceries 3?" })).toBeVisible();
  // They are saved one after another, in the order they were given.
  expect(decide).toHaveBeenCalledExactlyOnceWith(card(1), "yes");
  await act(async () => settle[0]?.(applied));
  expect(decide).toHaveBeenLastCalledWith(card(2), "no");
  await act(async () => settle[1]?.(applied));
  expect(h.toast.success).toHaveBeenCalledTimes(2);
});

it("puts a card that wasn't saved right behind the one being read, and says so", async () => {
  const { decide, settle } = held();
  render(<DecisionStack decisions={[card(1), card(2), card(3)]} decide={decide} />);
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  await act(async () => settle[0]?.({ outcome: "unconfirmed" }));
  expect(screen.getByRole("heading", { name: "Use Groceries 2?" })).toBeVisible();
  expect(within(screen.getByTestId("next-decision")).getByText("Use Groceries 1?")).toBeVisible();
  expect(screen.getByText("3 left")).toBeVisible();
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm this decision. You can retry.", {
    id: "toast-1",
    description: "It comes next: Use Groceries 1?",
  });
});

it("ignores the second tap of two, which was meant for the card before", async () => {
  const { decide } = held();
  render(<DecisionStack decisions={[card(1), card(2)]} decide={decide} />);
  const tap = (name: string) => {
    fireEvent.mouseDown(button(name));
    fireEvent.click(button(name));
  };
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5_000);
  await act(async () => tap("Yes: Use Groceries 1?"));
  await act(async () => tap("Yes: Use Groceries 2?"));
  now.mockRestore();
  expect(screen.getByRole("heading", { name: "Use Groceries 2?" })).toBeVisible();
  expect(decide).toHaveBeenCalledOnce();
});

it("tells its page what is left, and shows that more are on their way", async () => {
  const onWaiting = vi.fn();
  const { decide } = held();
  render(
    <DecisionStack
      decisions={[card(1)]}
      total={3}
      decide={decide}
      onWaiting={onWaiting}
      frame={(cards) => <section aria-label="Decisions">{cards}</section>}
    />,
  );
  expect(screen.getByText("3 left")).toBeVisible();
  expect(onWaiting).toHaveBeenLastCalledWith(1);
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  expect(onWaiting).toHaveBeenLastCalledWith(0);
  const section = screen.getByRole("region", { name: "Decisions" });
  expect(within(section).getByLabelText("Loading the next decision")).toBeVisible();
});

it("says that the last one was answered, but not when a refresh took it away", async () => {
  h.reduceMotion = false;
  setMotionStill(false);
  const { decide } = held();
  const view = render(<DecisionStack decisions={[card(1)]} decide={decide} />);
  await act(async () => {});
  await act(async () => fireEvent.click(button("Yes: Use Groceries 1?")));
  expect(h.done).toHaveBeenCalled();
  h.done.mockClear();
  view.unmount();
  const later = Date.now() + 5_000;
  vi.spyOn(Date, "now").mockReturnValue(later);
  const other = render(<DecisionStack decisions={[card(2)]} decide={decide} />);
  other.rerender(<DecisionStack decisions={[]} decide={decide} />);
  expect(h.done).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  setMotionStill(true);
});
