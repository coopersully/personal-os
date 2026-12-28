// @vitest-environment jsdom
/** An opened ritual at the largest text sizes: things go under each other and nothing is cut off. */
import type { RitualStep } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ritualPalette } from "./ritual-palette";
import { RitualStepSheet } from "./ritual-steps";
import { RitualTiles } from "./ritual-tiles";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ fontScale: 1 }));
type Styled = PropsWithChildren<{
  style?: object | ((state: { pressed: boolean }) => object);
  numberOfLines?: number;
  maxFontSizeMultiplier?: number;
  accessibilityLabel?: string;
}>;
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  const styled = ({ style }: Styled) =>
    JSON.stringify(typeof style === "function" ? style({ pressed: false }) : style);
  return {
    ...native,
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: h.fontScale, scale: 3 }),
    View: (props: Styled) => <div data-style={styled(props)}>{props.children}</div>,
    Text: (props: Styled) => (
      <span data-lines={props.numberOfLines} data-cap={props.maxFontSizeMultiplier}>
        {props.children}
      </span>
    ),
    Pressable: (props: Styled) => (
      <button type="button" aria-label={props.accessibilityLabel} data-style={styled(props)}>
        {props.children}
      </button>
    ),
  };
});
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("expo-crypto", () => ({}));
vi.mock("expo-haptics", () => ({}));
vi.mock("sonner-native", () => ({ toast: {} }));
vi.mock("../tasks/data", () => ({
  itemKey: ({ record }: { record: { id: string } }) => record.id,
}));
vi.mock("./ritual-source-step", () => ({
  RitualSourceItems: () => null,
  useRitualSource: () => ({}),
  useGlance: () => ({}),
}));
vi.mock("./ritual-acts", () => ({
  itemLine: () => null,
  useRitualTasks: () => ({
    items: [{ kind: "task", record: { id: "t", title: "Confirm the dentist" } }],
    failed: false,
    day: "2026-12-28",
  }),
}));
beforeEach(() => {
  h.fontScale = 1;
});
afterEach(cleanup);
const styleOf = (element: Element | null | undefined) =>
  JSON.parse((element as HTMLElement).dataset.style ?? "{}");
const sheet = (step: Partial<RitualStep>) => (
  <RitualStepSheet
    step={{ id: "s", label: "Step", kind: "short_text", ...step }}
    template="evening"
    value={undefined}
    acts={{ pending: false, set: {} } as never}
    over={false}
    onAnswer={vi.fn()}
    onBack={vi.fn()}
    onLeave={vi.fn()}
  />
);

it("puts a task's button under it, at the row's full width, only when the words are large", () => {
  const sort = sheet({ suggest: "today.sort" });
  const view = render(sort);
  const button = () => screen.getByRole("button", { name: /moves to tomorrow/ });
  expect(styleOf(button()).width).toBe(108);
  expect(styleOf(button().parentElement).flexDirection).toBe("row");
  h.fontScale = 3.1;
  view.rerender(<div>{sort}</div>);
  expect(styleOf(button()).width).toBeUndefined();
  expect(styleOf(button().parentElement).flexDirection).toBe("column");
  // A share of the height would make the row as low as its padding.
  expect(styleOf(screen.getByRole("button", { name: "Confirm the dentist" })).flex).toBeUndefined();
  expect(screen.getByText("Confirm the dentist").dataset.cap).toBe("1.6");
});

it("puts what happens to a written answer in one column when the words are large", () => {
  const view = render(sheet({}));
  const column = () => styleOf(screen.getByRole("button", { name: "Remember it" }).parentElement);
  expect(column().flexDirection).toBe("row");
  h.fontScale = 3.1;
  view.rerender(<div>{sheet({})}</div>);
  expect(column().flexDirection).toBe("column");
});

it("gives each step's tile the whole width and every line when the words are large", () => {
  const steps = ["One", "Two"].map((label) => ({
    step: { id: label, label, kind: "checkbox" } as RitualStep,
    done: false,
  }));
  const tiles = (
    <RitualTiles
      steps={steps}
      answers={{}}
      unsaved={{}}
      palette={ritualPalette("morning")}
      timeZone="UTC"
      over={false}
      onStep={vi.fn()}
    />
  );
  const view = render(tiles);
  const row = (name: string) => screen.getByRole("button", { name }).parentElement;
  expect(row("One, Tap when done")).toBe(row("Two, Tap when done"));
  expect(screen.getByText("One").dataset.lines).toBe("3");
  h.fontScale = 3.1;
  view.rerender(<div>{tiles}</div>);
  expect(row("One, Tap when done")).not.toBe(row("Two, Tap when done"));
  expect(screen.getByText("One").dataset.lines).toBeUndefined();
});
