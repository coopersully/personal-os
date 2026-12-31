// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { finishMotion, setMotionStill } from "../../components/motion";
import { Joined, Tray } from "./art";
import { between, useGlide } from "./glide";
import { ChoiceRow, Enter, Notice, Rows, SceneButton, SourceRow, TextButton } from "./parts";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Run = {
  to: number;
  duration: number;
  easing: (at: number) => number;
  value: { report: (value: number) => void };
  stopped: boolean;
};
const h = vi.hoisted(() => ({ runs: [] as Run[], dark: true }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  class Value {
    listener: ((state: { value: number }) => void) | null = null;
    constructor(public now: number) {}
    setValue(value: number) {
      this.now = value;
    }
    report(value: number) {
      this.now = value;
      this.listener?.({ value });
    }
    addListener(listener: (state: { value: number }) => void) {
      this.listener = listener;
      return "listener";
    }
    removeListener() {
      this.listener = null;
    }
    interpolate({ outputRange }: { outputRange: number[] }) {
      const [from = 0] = outputRange;
      return from + ((outputRange.at(-1) ?? 0) - from) * this.now;
    }
  }
  // The shared stand-ins leave out what things look like, which is what these tests are about.
  type Look = { color?: string; backgroundColor?: string; opacity?: number };
  const look = (style: unknown): Look =>
    Array.isArray(style)
      ? Object.assign({}, ...style.map(look))
      : style && typeof style === "object"
        ? style
        : {};
  const seen = (style: unknown) => {
    const { color, backgroundColor, opacity } = look(style);
    return { color, backgroundColor, opacity };
  };
  type Props = PropsWithChildren<{ style?: unknown }>;
  return {
    ...native,
    Text: ({ style, children }: Props) => <span style={seen(style)}>{children}</span>,
    Pressable: ({
      style,
      children,
      accessibilityLabel,
      disabled,
      onPress,
    }: PropsWithChildren<{
      style: (state: { pressed: boolean }) => unknown;
      accessibilityLabel: string;
      disabled?: boolean;
      onPress: () => void;
    }>) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={onPress}
        data-pressed={look(style({ pressed: true })).opacity}
        style={seen(style({ pressed: false }))}
      >
        {children}
      </button>
    ),
    Animated: {
      ...native.Animated,
      View: ({ style, children }: Props) => <div style={seen(style)}>{children}</div>,
      Value,
      timing: (
        value: Value,
        { toValue, duration, easing }: { toValue: number; duration: number; easing: Run["easing"] },
      ) => {
        const run: Run = { to: toValue, duration, easing, value, stopped: false };
        return {
          start: () => h.runs.push(run),
          stop: () => {
            run.stopped = true;
          },
        };
      },
    },
  };
});
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
vi.mock("../../components/icons", () => ({ Icon: ({ name }: { name: string }) => <i>{name}</i> }));
vi.mock("./scene", () => ({
  useScene: () => ({ dark: h.dark, scale: 1 }),
  workspaceColor: () => "#4318a0",
  workspaceName: (name: string) => name,
}));

beforeEach(() => {
  h.runs.length = 0;
  h.dark = true;
  setMotionStill(false);
});
afterEach(() => {
  cleanup();
  setMotionStill(true);
});

it("slows every block into place without passing it", () => {
  render(
    <>
      <Enter order={2}>one</Enter>
      <Enter drop order={1}>
        two
      </Enter>
    </>,
  );
  expect(h.runs).toHaveLength(2);
  for (const { easing } of h.runs) {
    const path = Array.from({ length: 101 }, (_, index) => easing(index / 100));
    // Held where it starts until its turn, then only ever forward.
    expect(path[0]).toBe(0);
    expect(path.at(-1)).toBeCloseTo(1);
    expect(Math.max(...path)).toBeLessThanOrEqual(1);
    expect(path).toEqual([...path].sort((a, b) => a - b));
  }
});

it("is simply there with Reduce Motion, and after a tap", () => {
  setMotionStill(true);
  render(<Enter>still</Enter>);
  expect(h.runs).toHaveLength(0);
  expect(screen.getByText("still")).toHaveStyle({ opacity: "1" });
  cleanup();
  setMotionStill(false);
  render(<Enter>moving</Enter>);
  expect(screen.getByText("moving")).toHaveStyle({ opacity: "0" });
  act(() => finishMotion());
  expect(h.runs[0]?.stopped).toBe(true);
  expect(screen.getByText("moving")).toHaveStyle({ opacity: "1" });
});

function Piece({ y, size }: { y: number; size: number }) {
  const at = useGlide({ y, size });
  return <output>{[at("y"), at("size")].join(" ")}</output>;
}
it("glides from wherever a piece is, also when the next question comes early", () => {
  const view = render(<Piece y={100} size={1} />);
  expect(h.runs).toHaveLength(0);
  view.rerender(<Piece y={0} size={0.5} />);
  expect(screen.getByRole("status")).toHaveTextContent("100 1");
  act(() => h.runs[0]?.value.report(0.5));
  view.rerender(<Piece y={200} size={1} />);
  // Halfway to the last place is where the new way starts.
  expect(screen.getByRole("status")).toHaveTextContent("50 0.75");
  expect(h.runs).toHaveLength(2);
  expect(h.runs[0]?.stopped).toBe(true);
  act(() => finishMotion());
  view.rerender(<Piece y={0} size={1} />);
  expect(screen.getByRole("status")).toHaveTextContent("200 1");
  setMotionStill(true);
  view.rerender(<Piece y={40} size={1} />);
  expect(screen.getByRole("status")).toHaveTextContent("40 1");
  expect(between<Record<string, number>>({}, { y: 10 }, 0.5)).toEqual({ y: 5 });
});

it("sends things into a workspace's icon when they arrive, once", () => {
  const tray = (note: string | null) => <Tray arrivals={[{ workspace: "tasks", note }]} />;
  const view = render(tray(null));
  act(() => finishMotion());
  h.runs.length = 0;
  view.rerender(tray("12 to-dos"));
  expect(screen.getByText("12 to-dos")).toBeVisible();
  expect(h.runs).toHaveLength(1);
  act(() => finishMotion());
  view.rerender(tray("13 to-dos"));
  expect(h.runs).toHaveLength(1);
});

it.each([true, false])("draws a button and a notification on either ground (dark %s)", (dark) => {
  h.dark = dark;
  const press = vi.fn();
  render(
    <>
      <SceneButton label="Go on" onPress={press} />
      <SceneButton label="Later" quiet onPress={press} />
      <SceneButton label="Sign in" bare wide disabled onPress={press} />
      <Notice icon="mail" title="Jo wrote" detail="Lunch?" when="now" />
      <Rows>
        <b>first</b>
        <b key="named">second</b>
      </Rows>
    </>,
  );
  // The card is light on the graphite, so its words are dark there in either theme.
  if (dark) expect(screen.getByText("Jo wrote")).toHaveStyle({ color: "#202024" });
  expect(screen.getByText("now")).toBeVisible();
  // Words never have the color of the button they are on.
  for (const name of ["Go on", "Later"]) {
    const button = screen.getByRole("button", { name });
    expect(screen.getByText(name).style.color).not.toBe(button.style.backgroundColor);
  }
  expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
});

it("shows a plus for an agent that has no mark", () => {
  render(<Joined host="other" />);
  expect(screen.getByText("add")).toBeInTheDocument();
});

it("dims whatever is pressed, and keeps what is off dim", () => {
  const press = vi.fn();
  const row = { mark: null, title: "Google", detail: "Mail", onPress: press };
  render(
    <>
      <SceneButton label="Go on" onPress={press} />
      <TextButton label="Send again" onPress={press} />
      <TextButton label="Wait" disabled onPress={press} />
      <ChoiceRow title="Claude" detail="Yours" chosen onPress={press} />
      <ChoiceRow title="Codex" chosen={false} onPress={press} />
      <SourceRow {...row} state="idle" />
      <SourceRow {...row} title="Bank" state="idle" disabled />
      <SourceRow {...row} title="iCloud" state="done" onAdjust={press} />
      <SourceRow {...row} title="Reminders" state="done" />
    </>,
  );
  for (const name of ["Go on", "Send again", "Claude. Yours", "Codex", "Adjust iCloud"]) {
    const button = screen.getByRole("button", { name });
    expect(button).not.toHaveStyle({ opacity: "0.5" });
    expect(Number(button.dataset.pressed)).toBeLessThan(1);
    fireEvent.click(button);
  }
  expect(press).toHaveBeenCalledTimes(5);
  for (const name of ["Wait", "Bank, Mail, Connect"]) {
    const button = screen.getByRole("button", { name });
    expect(button).toBeDisabled();
    expect(button).toHaveStyle({ opacity: "0.5" });
  }
});
