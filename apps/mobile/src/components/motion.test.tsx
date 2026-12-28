// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type CSSProperties, type PropsWithChildren, useLayoutEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RunwayPicture } from "../features/finances/overview-picture";
import { MemorySkyArt } from "../features/knowledge/memory-picture";
import type { SkyCluster } from "../features/knowledge/sky-layout";
import { MailLoading } from "../features/mail/loading";
import { StepsArc } from "../features/rituals/steps-picture";
import { AgentWires, phoneWires } from "../features/settings/agents-wires";
import { WeekTowers } from "../features/tasks/week-picture";
import { ShownPage } from "../navigation/shown";
import { DrawingPlace, useDrawing } from "./drawing";
import { popStep, step } from "./drawing-steps";
import {
  Arrive,
  finishMotion,
  KeyElement,
  MeterFill,
  MotionRoot,
  Pop,
  setMotionStill,
} from "./motion";
import { Picture } from "./picture";
import { picturePalette } from "./picture-palette";
import { Placeholder } from "./placeholder";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Run = {
  to: number;
  delay: number;
  at: (part: number) => number;
  begin: () => void;
  end: () => void;
  stopped: boolean;
};
const h = vi.hoisted(() => ({
  runs: [] as Run[],
  reduced: async () => false,
  change: undefined as undefined | ((value: boolean) => void),
  removed: 0,
}));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  const { useLayoutEffect, useState } = await import("react");
  class Value {
    listeners = new Set<(state: { value: number }) => void>();
    /** Set by the first native animation. From then on iOS ignores what React says about the view. */
    native = false;
    onScreen: number;
    constructor(public value: number) {
      this.onScreen = value;
    }
    setValue(value: number) {
      this.onScreen = value;
      this.report(value);
    }
    /** What JavaScript is told, which changes nothing on screen for a native value. */
    report(value: number) {
      this.value = value;
      if (!this.native) this.onScreen = value;
      for (const listener of [...this.listeners]) listener({ value });
    }
    addListener(listener: (state: { value: number }) => void) {
      this.listeners.add(listener);
      return listener;
    }
    removeListener(listener: (state: { value: number }) => void) {
      this.listeners.delete(listener);
    }
    interpolate({ outputRange }: { outputRange: (string | number)[] }) {
      return {
        of: this,
        read: () => {
          const [first, last] = [outputRange[0], outputRange.at(-1)];
          return typeof first === "string"
            ? `${this.value}%`
            : (first as number) + ((last as number) - (first as number)) * this.value;
        },
      };
    }
  }
  type Moving = Value | { of: Value; read: () => string | number };
  const read = (value: unknown) =>
    value instanceof Value
      ? value.onScreen
      : value && typeof value === "object" && "read" in value
        ? (value as { read: () => unknown }).read()
        : value;
  type Style = Record<string, unknown> & { transform?: Record<string, Moving>[] };
  const flat = (style: unknown): Style => Object.assign({}, ...[style].flat(9).filter(Boolean));
  /** Shows the live opacity, width and scale of an animated view. */
  const Moved = ({
    style,
    children,
    testID,
  }: PropsWithChildren<{ style?: unknown; testID?: string }>) => {
    const [, draw] = useState(0);
    const all = flat(style);
    const [held, hold] = useState<Value>();
    const fading =
      all.opacity instanceof Value ? all.opacity : (all.opacity as { of?: Value } | undefined)?.of;
    const fade = fading ?? held;
    const moving = [all.opacity, all.width, ...(all.transform ?? []).flatMap(Object.values)];
    useLayoutEffect(() => {
      const values = moving.map((item) =>
        item instanceof Value ? item : (item as { of?: Value })?.of,
      );
      const listener = () => draw((count) => count + 1);
      if (fading) hold(fading);
      for (const value of values) value?.addListener(listener);
      return () => {
        for (const value of values) value?.removeListener(listener);
      };
    });
    const scale = all.transform?.find((item) => "scale" in item)?.scale;
    const tall = all.transform?.find((item) => "scaleY" in item)?.scaleY;
    return (
      <div
        data-testid={testID}
        data-moving=""
        data-scale={scale === undefined ? undefined : String(read(scale))}
        data-tall={tall === undefined ? undefined : String(read(tall))}
        style={
          {
            opacity: fade?.native ? fade.onScreen : read(all.opacity),
            width: read(all.width),
          } as CSSProperties
        }
      >
        {children}
      </div>
    );
  };
  return {
    ...native,
    Platform: { OS: "ios" },
    StyleSheet: { ...native.StyleSheet, absoluteFill: {} },
    View: ({
      onStartShouldSetResponderCapture: capture,
      ...props
    }: Parameters<typeof native.View>[0] & { onStartShouldSetResponderCapture?: () => boolean }) =>
      capture ? (
        <div data-testid="root" onMouseDownCapture={() => void capture()}>
          {props.children}
        </div>
      ) : (
        <native.View {...props} />
      ),
    Easing: { out: () => (value: number) => value, back: () => 0 },
    AccessibilityInfo: {
      isReduceMotionEnabled: () => h.reduced(),
      addEventListener: (_name: string, change: (value: boolean) => void) => {
        h.change = change;
        return { remove: () => h.removed++ };
      },
    },
    Animated: {
      Value,
      View: Moved,
      sequence: () => ({}),
      loop: () => ({ start() {}, stop() {} }),
      timing: (
        value: Value,
        {
          toValue,
          delay = 0,
          easing = (part) => part,
          useNativeDriver,
        }: {
          toValue: number;
          delay?: number;
          easing?: (part: number) => number;
          useNativeDriver: boolean;
        },
      ) => {
        const run: Run = {
          to: toValue,
          delay,
          at: easing,
          begin: () => {},
          end: () => {},
          stopped: false,
        };
        return {
          start: (done: (result: { finished: boolean }) => void) => {
            run.begin = () => {
              value.native = useNativeDriver;
              value.onScreen = 0.4;
            };
            run.end = () => {
              value.setValue(toValue);
              done({ finished: true });
            };
            h.runs.push(run);
          },
          stop: () => {
            run.stopped = true;
            // iOS reports where a native animation stopped a moment later, over whatever was set.
            if (value.native) queueMicrotask(() => value.report(0.4));
          },
        };
      },
    },
  };
});
vi.mock("react-native-svg", async () => {
  const { createElement } = await import("react");
  const Shape =
    (name: string) =>
    ({ children, ...props }: PropsWithChildren<Record<string, unknown>>) =>
      createElement("i", { "data-shape": JSON.stringify({ name, ...props }) }, children);
  return Object.assign(
    { default: Shape("Svg") },
    ...[
      "Circle",
      "ClipPath",
      "Defs",
      "G",
      "Image",
      "Line",
      "LinearGradient",
      "Mask",
      "Path",
      "Rect",
      "Stop",
      "Text",
    ].map((name) => ({ [name]: Shape(name) })),
  );
});

beforeEach(() => setMotionStill(false));
afterEach(() => {
  cleanup();
  finishMotion();
  setMotionStill(true);
  h.runs = [];
  h.reduced = async () => false;
});
const opacity = (id: string) => screen.getByTestId(id).style.opacity;

const page = (ready: boolean) =>
  ready ? (
    <>
      <Arrive testID="first">
        <Arrive testID="inner">Rent</Arrive>
      </Arrive>
      <Arrive testID="second">Power</Arrive>
    </>
  ) : (
    <Placeholder label="Loading bills" />
  );

it("brings content in, block after block, when it replaces its placeholder", () => {
  const view = render(page(false));
  view.rerender(page(true));
  expect([opacity("first"), opacity("second")]).toEqual(["0", "0"]);
  expect(h.runs.map((run) => run.delay)).toEqual([0, 30]);
  // A block inside an arriving block comes with it instead of moving twice.
  expect(screen.getByTestId("inner")).not.toHaveAttribute("data-moving");
  act(() => h.runs[0]?.end());
  expect([opacity("first"), opacity("second")]).toEqual(["1", "0"]);
  // A refresh plays nothing again.
  view.rerender(page(true));
  expect(h.runs).toHaveLength(2);
});

it("brings mail in when it replaces the inbox placeholder", () => {
  const inbox = (ready: boolean) =>
    ready ? (
      <Arrive testID="mail">Lease renewal</Arrive>
    ) : (
      <MailLoading kind="inbox" label="Loading Inbox" />
    );
  const view = render(inbox(false));
  view.rerender(inbox(true));
  expect(opacity("mail")).toBe("0");
  act(finishMotion);
  expect(opacity("mail")).toBe("1");
});

it("doesn't move cached content, or content beside something that is still loading", async () => {
  render(page(true));
  expect(screen.getByTestId("first")).not.toHaveAttribute("data-moving");
  cleanup();
  const beside = (open: boolean) => (
    <>
      <Placeholder />
      {open && <Arrive testID="beside">Here</Arrive>}
    </>
  );
  const view = render(beside(false));
  view.rerender(beside(true));
  expect(opacity("beside")).toBe("1");
  expect(h.runs).toHaveLength(0);
});

it("finishes everything on a tap, and still gives the tap to what is under it", async () => {
  const press = vi.fn();
  const app = (ready: boolean) => (
    <MotionRoot>
      {page(ready)}
      <button type="button" onClick={press}>
        Pay
      </button>
    </MotionRoot>
  );
  const view = render(app(false));
  await act(async () => {});
  view.rerender(app(true));
  expect(opacity("second")).toBe("0");
  // The first block is halfway, and the second still waits for its turn.
  act(() => h.runs[0]?.begin());
  const button = screen.getByRole("button", { name: "Pay" });
  fireEvent.mouseDown(button);
  fireEvent.click(button);
  // Past iOS's late report of where each animation stopped.
  await act(async () => {});
  expect([opacity("first"), opacity("second")]).toEqual(["1", "1"]);
  expect(h.runs.every((run) => run.stopped)).toBe(true);
  expect(press).toHaveBeenCalledOnce();
  view.unmount();
  expect(h.removed).toBeGreaterThan(0);
});

it("shows final states at once under Reduce Motion, also when it is turned on midway", async () => {
  h.reduced = async () => true;
  const view = render(<MotionRoot>{page(false)}</MotionRoot>);
  await act(async () => {});
  view.rerender(<MotionRoot>{page(true)}</MotionRoot>);
  expect(screen.getByTestId("first")).not.toHaveAttribute("data-moving");
  view.rerender(<MotionRoot>{page(false)}</MotionRoot>);
  act(() => h.change?.(false));
  view.rerender(<MotionRoot>{page(true)}</MotionRoot>);
  expect(opacity("first")).toBe("0");
  act(() => h.change?.(true));
  expect(opacity("first")).toBe("1");
});

it("stays still when the setting can't be read", async () => {
  setMotionStill(true);
  h.reduced = () => Promise.reject(new Error("unavailable"));
  render(<MotionRoot>{page(false)}</MotionRoot>);
  await act(async () => {});
  render(page(true));
  expect(h.runs).toHaveLength(0);
});

it("pops a mark only when it turns on", async () => {
  const mark = (on: boolean) => <Pop testID="mark" on={on} />;
  const view = render(mark(true));
  expect(h.runs).toHaveLength(0);
  view.rerender(mark(false));
  expect(h.runs).toHaveLength(0);
  view.rerender(mark(true));
  expect(screen.getByTestId("mark").dataset.scale).toBe("0.6");
  await act(async () => finishMotion());
  expect(screen.getByTestId("mark").dataset.scale).toBe("1");
  view.unmount();
  setMotionStill(true);
  render(mark(true));
  expect(screen.getByTestId("mark")).not.toHaveAttribute("data-moving");
});

it("fills a bar once, then moves it only when its amount changes", () => {
  const bar = (percent: number) => (
    <div data-testid="bar">
      <MeterFill percent={percent} />
    </div>
  );
  const cached = render(bar(40));
  expect(h.runs).toHaveLength(0);
  cached.unmount();
  const width = () => (screen.getByTestId("bar").firstElementChild as HTMLElement).style.width;
  const view = render(<Placeholder />);
  view.rerender(bar(40));
  expect(width()).toBe("0%");
  act(() => h.runs[0]?.end());
  expect(width()).toBe("40%");
  view.rerender(bar(40));
  expect(h.runs).toHaveLength(1);
  view.rerender(bar(140));
  expect(h.runs[1]?.to).toBe(100);
  // The setting can change while the bar is on screen.
  act(() => setMotionStill(true));
  view.rerender(bar(20));
  expect(width()).toBe("20%");
  expect(h.runs).toHaveLength(2);
});

it("moves each step of a drawing within its own part of the time", () => {
  expect([step(0.1, 0.2, 0.6), step(0.6, 0.2, 0.6), step(1, 0.2, 0.6)]).toEqual([0, 1, 1]);
  expect(popStep(0, 0, 1)).toBeCloseTo(0);
  expect(popStep(0.7, 0, 1)).toBeGreaterThan(1);
  expect(popStep(1, 0, 1)).toBe(1);
});

const shape = {
  line: "M0 0H390",
  area: "M0 0H390V9H0Z",
  start: { x: 18, y: 20 },
  sun: { x: 340, y: 40 },
  keep: null,
  dots: [{ x: 200, y: 60 }],
  labels: [],
  payday: { x: 380, y: 90, text: "Payday" },
} as unknown as Parameters<typeof RunwayPicture>[0]["shape"];
const stars = [
  { id: "a", x: 60, y: 60, r: 4 },
  { id: "b", x: 90, y: 80, r: 3 },
] as SkyCluster["dots"];
const drawings = [
  ["hill", <RunwayPicture key="hill" shape={shape} />],
  [
    "week",
    <WeekTowers
      key="week"
      height={246}
      days={[0, 1, 2, 3, 4, 5, 6].map((day) => ({
        date: `2026-12-${20 + day}`,
        booked: day * 60,
        added: 90,
      }))}
    />,
  ],
  ["ritual steps", <StepsArc key="steps" count={5} ink="#ffffff" />],
  [
    "agents' day",
    <AgentWires
      key="day"
      apps={[
        {
          id: "claude",
          kind: "app",
          name: "Claude",
          returnsTo: "claude.ai",
          account: null,
          access: { mail: "change", tasks: "read" },
          actsAlone: [],
          allOrNothing: false,
          live: true,
          connectedAt: "2026-12-01T09:00:00.000Z",
          lastUsedAt: "2026-12-24T14:00:00.000Z",
          expiresAt: null,
          agents: ["mail"],
        },
      ]}
      areas={["mail", "tasks"]}
      layout={phoneWires}
      now={new Date("2026-12-24T14:00:00.000Z")}
      overview={
        {
          since: "2026-12-23T22:00:00.000Z",
          asOf: "2026-12-24T14:00:00.000Z",
          agents: [],
          runs: [
            { id: "1", agent: "mail", at: "2026-12-23T22:00:00.000Z", failed: false, changes: 4 },
            { id: "2", agent: "mail", at: "2026-12-24T14:00:00.000Z", failed: true, changes: 0 },
          ],
        } as unknown as Parameters<typeof AgentWires>[0]["overview"]
      }
    />,
  ],
  [
    "memory sky",
    <MemorySkyArt
      key="sky"
      clusters={(["people", "work", "you"] as const).map((id) => ({
        id,
        label: id,
        color: "#ffffff",
        count: 2,
        center: { x: 75, y: 70 },
        labelY: 110,
        dots: stars,
        links: [[stars[0], stars[1]] as SkyCluster["links"][number]],
      }))}
    />,
  ],
] as const;
it.each(drawings)("draws the %s once, and ends on exactly the still drawing", (_, picture) => {
  setMotionStill(true);
  const still = render(picture);
  const final = still.container.innerHTML.replace(/_r_\w+_/g, "id");
  still.unmount();
  setMotionStill(false);
  // Memory's sky is empty while it loads, which must not use up the one time it is drawn.
  render(<MemorySkyArt clusters={[]} />).unmount();
  h.runs = [];
  const view = render(picture);
  const now = () => view.container.innerHTML.replace(/_r_\w+_/g, "id");
  expect(now()).not.toBe(final);
  act(() => h.runs[0]?.end());
  expect(now()).toBe(final);
  view.rerender(picture);
  expect(h.runs).toHaveLength(1);
  // Coming back to the page shows it finished.
  view.unmount();
  expect(render(picture).container.innerHTML.replace(/_r_\w+_/g, "id")).toBe(final);
  expect(h.runs).toHaveLength(1);
});

it("stops a drawing that leaves the screen, keeps one that is renamed, and settles one when motion is turned off", () => {
  const seen: number[] = [];
  function Drawn({ name }: { name: string }) {
    seen.push(useDrawing(name));
    return null;
  }
  const view = render(<Drawn name="left" />);
  view.unmount();
  expect(h.runs[0]?.stopped).toBe(true);
  render(<Drawn name="settled" />);
  const edited = render(<Drawn name="old goal" />);
  const runs = h.runs.length;
  edited.rerender(<Drawn name="new goal" />);
  edited.unmount();
  render(<Drawn name="new goal" />);
  expect(h.runs).toHaveLength(runs);
  // An example of a drawing doesn't use up the real one.
  render(
    <DrawingPlace.Provider value="tour ">
      <Drawn name="example" />
    </DrawingPlace.Provider>,
  );
  render(<Drawn name="example" />);
  expect(h.runs).toHaveLength(runs + 2);
  act(() => setMotionStill(true));
  expect(seen.at(-1)).toBe(1);
});

it("changes the plain sky into the drawing's sky as the words arrive", () => {
  const sky = (ready: boolean) => (
    <Picture
      palette={ready ? picturePalette.calendar : picturePalette.fog}
      title={ready ? "Standup at 9" : "Loading your day"}
      art={ready ? <RunwayPicture shape={shape} /> : null}
      artHeight={100}
    />
  );
  const view = render(sky(false));
  const skies = () =>
    [...view.container.querySelectorAll("[data-shape]")].filter((item) =>
      (item as HTMLElement).dataset.shape?.includes('"width":"10"'),
    ).length;
  expect(skies()).toBe(1);
  view.rerender(sky(true));
  expect(skies()).toBe(2);
  // The sentence and the drawing pop in while the sky changes behind them.
  const pop = () =>
    screen.getByRole("heading", { name: "Standup at 9" }).closest<HTMLElement>("[data-moving]")
      ?.dataset.scale;
  expect(pop()).toBe("0.9");
  // The drawing is as wide as the page, so it grows only in height: no gap opens beside it.
  const [drawing] = [...view.container.querySelectorAll<HTMLElement>("[data-moving]")].slice(-1);
  expect([drawing?.dataset.scale, drawing?.dataset.tall]).toEqual([undefined, "0.9"]);
  act(finishMotion);
  expect(skies()).toBe(1);
  expect(pop()).toBe("1");
});

it("pops a page's key element each time the page is opened, never out of sight", async () => {
  const scale = () => screen.getByTestId("key").dataset.scale;
  const frames: unknown[] = [];
  function Words() {
    useLayoutEffect(() => void frames.push(scale()));
    return "You’re okay";
  }
  const page = (shown: boolean, ready = true) => (
    <ShownPage shown={shown}>
      <KeyElement testID="key" ready={ready} after={60}>
        <Words />
      </KeyElement>
    </ShownPage>
  );
  const view = render(page(false));
  // Loaded ahead of time: nothing has moved yet.
  expect(h.runs).toHaveLength(0);
  view.rerender(page(true, false));
  expect(h.runs).toHaveLength(0);
  frames.length = 0;
  view.rerender(page(true));
  // Its hold is part of the animation, so it is in its starting place from the first frame on.
  expect([scale(), h.runs[0]?.delay]).toEqual(["0.9", 0]);
  expect([0, 0.14, 0.16, 1].map((part) => (h.runs[0]?.at(part) ?? 0) > 0)).toEqual([
    false,
    false,
    true,
    true,
  ]);
  // It was there in the very first frame, not put there in a second one.
  expect(frames).toEqual(["0.9"]);
  act(() => h.runs[0]?.end());
  expect(scale()).toBe("1");
  // A refresh keeps still, and coming back pops again.
  view.rerender(page(true));
  expect(h.runs).toHaveLength(1);
  view.rerender(page(false));
  view.rerender(page(true));
  expect(h.runs).toHaveLength(2);
  act(() => h.runs[1]?.begin());
  await act(async () => finishMotion());
  expect(scale()).toBe("1");
  act(() => setMotionStill(true));
  view.rerender(page(false));
  view.rerender(page(true));
  expect(h.runs).toHaveLength(2);
});

it("draws a picture when its page is first seen, not when it loads ahead of time", () => {
  let progress = 0;
  function Drawn() {
    progress = useDrawing("seen later");
    return null;
  }
  const page = (shown: boolean) => (
    <ShownPage shown={shown}>
      <Drawn />
    </ShownPage>
  );
  const view = render(page(false));
  expect(h.runs).toHaveLength(0);
  view.rerender(page(true));
  expect(h.runs).toHaveLength(1);
  // Leaving part way leaves it finished.
  view.rerender(page(false));
  expect(h.runs[0]?.stopped).toBe(true);
  expect(progress).toBe(1);
  view.rerender(page(true));
  expect(h.runs).toHaveLength(1);
});
