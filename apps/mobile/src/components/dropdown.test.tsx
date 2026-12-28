// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type PropsWithChildren, type Ref, useImperativeHandle } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  Dropdown,
  type DropdownGroup,
  DropdownMenu,
  dropdownPlace,
  dropdownRadius,
  dropdownRow,
  touchAnchor,
} from "./dropdown";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Props = PropsWithChildren<Record<string, unknown>>;
const h = vi.hoisted(() => ({
  os: "ios",
  dark: false,
  still: true,
  measures: true,
  pressed: false,
  window: { width: 390, height: 844, fontScale: 1, scale: 3 },
  frame: [300, 200, 44, 44] as [number, number, number, number],
  touch: {} as Record<string, number>,
  focus: vi.fn(),
  scrollTo: vi.fn(),
  timing: [] as { toValue: number; done?: () => void }[],
  modal: {} as Record<string, undefined | (() => void)>,
  views: [] as Record<string, unknown>[],
}));
vi.mock("react-native", () => {
  const flat = (style: unknown): object =>
    Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : ((style as object) ?? {});
  const View = ({ children, style, ...props }: Props) => {
    h.views.push({ ...props, style: flat(style) });
    return (
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role comes from the component.
      <div role={props.accessibilityRole as string} aria-label={props.accessibilityLabel as string}>
        {children}
      </div>
    );
  };
  return {
    Platform: {
      get OS() {
        return h.os;
      },
    },
    StyleSheet: { hairlineWidth: 1, absoluteFill: {} },
    useWindowDimensions: () => h.window,
    AccessibilityInfo: { sendAccessibilityEvent: h.focus },
    Animated: {
      View,
      Value: class {
        setValue() {}
        interpolate() {
          return 1;
        }
      },
      timing: (_value: unknown, { toValue }: { toValue: number }) => ({
        start: (done?: () => void) => void h.timing.push({ toValue, ...(done && { done }) }),
      }),
    },
    View,
    Text: ({ children, accessibilityRole }: Props) =>
      accessibilityRole === "header" ? <h2>{children}</h2> : <span>{children}</span>,
    ScrollView: ({ ref, ...props }: Props & { ref?: Ref<unknown> }) => {
      useImperativeHandle(ref, () => ({ scrollTo: h.scrollTo }));
      return <View {...props} />;
    },
    Modal: ({ children, ...props }: Props) => {
      h.modal = props as typeof h.modal;
      return props.visible ? <div role="dialog">{children}</div> : null;
    },
    Pressable: ({
      children,
      ref,
      style,
      ...props
    }: Omit<Props, "children"> & { children?: unknown; ref?: Ref<unknown> }) => {
      const state = props.accessibilityState as
        | { checked?: boolean; expanded?: boolean }
        | undefined;
      const look = typeof style === "function" ? flat(style({ pressed: true })) : flat(style);
      h.views.push({ ...props, style: look });
      useImperativeHandle(ref, () => ({
        name: props.accessibilityLabel,
        ...(h.measures && {
          measureInWindow: (done: (...frame: number[]) => void) => done(...h.frame),
        }),
      }));
      return (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role comes from the component.
        <button
          type="button"
          role={props.accessibilityRole as string}
          aria-label={props.accessibilityLabel as string}
          aria-checked={state?.checked}
          aria-expanded={state?.expanded}
          disabled={props.disabled as boolean}
          onClick={() => (props.onPress as (event: unknown) => void)({ nativeEvent: h.touch })}
        >
          {typeof children === "function" ? children({ pressed: h.pressed }) : children}
        </button>
      );
    },
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("./icons", () => ({ Icon: ({ name }: { name: string }) => <i data-icon={name} /> }));
vi.mock("./motion", () => ({ motionIsStill: () => h.still, settle: (value: number) => value }));
vi.mock("./color-tile", () => ({
  ColorTile: ({ icon, tile }: { icon: string; tile: string }) => (
    <b data-icon={icon} title={tile} />
  ),
}));
vi.mock("../theme", () => ({
  withAlpha: (color: string, alpha: number) => `${color} ${alpha.toFixed(2)}`,
  motion: { leave: 200, feedback: 100 },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16 },
  useTheme: () => ({
    dark: h.dark,
    ink: "ink",
    secondary: "secondary",
    canvas: "canvas",
    surface: "surface",
    line: "line",
    pressed: "pressed",
    destructive: "destructive",
  }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(h, {
    os: "ios",
    dark: false,
    still: true,
    measures: true,
    pressed: false,
    window: { width: 390, height: 844, fontScale: 1, scale: 3 },
    frame: [300, 200, 44, 44],
    touch: {},
    timing: [],
    modal: {},
    views: [],
  });
  h.focus.mockClear();
  h.scrollTo.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const window = { width: 390, height: 844 };
const insets = { top: 59, bottom: 34, left: 0, right: 0 };
const press = (name: string, role = "button") => fireEvent.click(screen.getByRole(role, { name }));
/** What iOS reports when the menu's modal has left the screen. */
const tell = (event: string) => act(() => h.modal[event]?.());
const gone = () => tell("onDismiss");
const placed = () => h.views.findLast(({ style }) => (style as { minWidth?: number }).minWidth);

it("opens under its control, lined up with the nearer side", () => {
  const right = dropdownPlace({ x: 300, y: 200, width: 44, height: 44 }, 200, 300, window, insets);
  expect(right).toMatchObject({ up: false, right: true, style: { top: 250, right: 46 } });
  const left = dropdownPlace({ x: 20, y: 200, width: 44, height: 44 }, 200, 300, window, insets);
  expect(left).toMatchObject({ right: false, style: { top: 250, left: 20 } });
});

it("opens at the end of a row that keeps its value there", () => {
  const row = { x: 20, y: 200, width: 300, height: 44 };
  expect(dropdownPlace(row, 200, 300, window, insets)).toMatchObject({ right: false });
  expect(dropdownPlace(row, 200, 300, window, insets, true)).toMatchObject({ right: true });
});

it("opens above when only there it fits, and never past the safe area", () => {
  const up = dropdownPlace({ x: 380, y: 700, width: 44, height: 44 }, 300, 300, window, insets);
  expect(up).toMatchObject({ up: true, style: { bottom: 150, right: 12 } });
  expect(up.maxHeight).toBe(700 - 6 - 59 - 12);
  // Too tall for either side: it takes the larger one and scrolls.
  const tall = dropdownPlace({ x: 0, y: 300, width: 44, height: 44 }, 2000, 300, window, insets);
  expect(tall).toMatchObject({ up: false, maxHeight: 844 - 34 - 12 - 350, style: { left: 12 } });
  // A control scrolled off the screen still gets a menu a person can use.
  const off = dropdownPlace({ x: 0, y: 900, width: 10, height: 10 }, 100, 300, window, insets);
  expect(off.style).toEqual({ bottom: 46, left: 12 });
});

it("stays whole on the screen when it opens in the middle", () => {
  const touch = (x: number) =>
    dropdownPlace({ x, y: 200, width: 0, height: 0 }, 200, 300, window, insets).style;
  expect(touch(180)).toMatchObject({ left: 78 });
  expect(touch(200)).toMatchObject({ right: 78 });
});

it("reads a touch inside a sheet as a place on the screen", () => {
  const nativeEvent = { pageX: 30, pageY: 40, screenX: 30, screenY: 100 };
  expect(touchAnchor({ nativeEvent })).toEqual({ x: 30, y: 100, width: 0, height: 0 });
  expect(touchAnchor()).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  h.os = "web";
  expect(touchAnchor({ nativeEvent })).toMatchObject({ x: 30, y: 40 });
});

const groups = (act = vi.fn()): DropdownGroup[] => [
  { id: "main", items: [{ id: "edit", label: "Edit", icon: "edit", onPress: act }] },
  { id: "empty", items: [] },
  {
    id: "sort",
    title: "Sort by",
    items: [
      { id: "date", label: "Date", choice: "radio", selected: true, onPress: act },
      { id: "name", label: "Name", choice: "radio", onPress: act },
      { id: "unread", label: "Unread", choice: "checkbox", stays: true, onPress: act },
    ],
  },
  {
    id: "end",
    items: [
      { id: "off", label: "Archive", disabled: true, onPress: act },
      { id: "remove", label: "Remove", destructive: true, onPress: act },
    ],
  },
];
/** How the inside of one row is drawn: the view after its control. */
const face = (label: string) =>
  h.views[h.views.findLastIndex((view) => view.accessibilityLabel === label) + 1]?.style;
const show = (act = vi.fn()) => {
  render(
    <Dropdown label="Actions" hint="Opens a menu" groups={groups(act)}>
      dots
    </Dropdown>,
  );
  return act;
};

it("draws the app's own rows, groups and values, and says what each one is", () => {
  show();
  expect(screen.queryByRole("dialog")).toBeNull();
  press("Actions");
  expect(screen.getByRole("button", { name: "Actions" }).getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(screen.getByRole("menu", { name: "Actions" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Sort by" })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Date" }).getAttribute("aria-checked")).toBe("true");
  expect(
    screen.getByRole("radio", { name: "Date" }).querySelector("[data-icon=save]"),
  ).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Name" }).querySelector("[data-icon=save]")).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Unread" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Archive" })).toHaveProperty("disabled", true);
  expect(face("Edit")).toMatchObject({ minHeight: dropdownRow, backgroundColor: "transparent" });
  // The value that is set stands on a tint, and what can't be used is faint.
  expect(face("Date")).toMatchObject({ backgroundColor: "pressed" });
  expect(face("Archive")).toMatchObject({ opacity: 0.4 });
  // One hairline between two groups that hold rows, and none for the empty one.
  const lines = h.views.filter(
    ({ style }) => (style as { backgroundColor?: string }).backgroundColor === "line",
  );
  expect(lines).toHaveLength(2);
  expect(h.views).toContainEqual(
    expect.objectContaining({
      style: expect.objectContaining({ borderRadius: dropdownRadius, backgroundColor: "canvas" }),
    }),
  );
});

it("is a step lighter than the page in dark", () => {
  h.dark = true;
  show();
  press("Actions");
  expect(h.views).toContainEqual(
    expect.objectContaining({ style: expect.objectContaining({ backgroundColor: "surface" }) }),
  );
});

it("runs what was picked once, after iOS has taken the menu away", () => {
  const picked = show();
  press("Actions");
  press("Edit");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(picked).not.toHaveBeenCalled();
  gone();
  expect(picked).toHaveBeenCalledOnce();
  // Focus is back on the control before the action opens anything.
  expect(h.focus.mock.lastCall?.[0]).toMatchObject({ name: "Actions" });
  gone();
  act(() => vi.runAllTimers());
  expect(picked).toHaveBeenCalledOnce();
});

it("still runs the action when iOS never says the menu is gone", () => {
  const picked = show();
  press("Actions");
  press("Remove");
  cleanup();
  expect(picked).not.toHaveBeenCalled();
  act(() => vi.runAllTimers());
  expect(picked).toHaveBeenCalledOnce();
});

it("runs the action at once in a browser", () => {
  h.os = "web";
  const picked = show();
  press("Actions");
  expect(screen.queryByRole("menu")).toBeNull();
  press("Edit");
  expect(picked).toHaveBeenCalledOnce();
  expect(h.focus).not.toHaveBeenCalled();
});

it("stays open while several things are switched", () => {
  const picked = show();
  press("Actions");
  press("Unread", "checkbox");
  press("Unread", "checkbox");
  expect(picked).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("closes without acting on a tap outside, the VoiceOver escape and the system's request", () => {
  const picked = show();
  const escapes = () => h.views.filter((view) => view.onAccessibilityEscape).slice(-2);
  const closes = [
    () => press("Close menu"),
    () => h.modal.onRequestClose?.(),
    () => (escapes()[0].onAccessibilityEscape as () => void)(),
    () => (escapes()[1].onAccessibilityEscape as () => void)(),
  ];
  for (const close of closes) {
    press("Actions");
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => void close());
    expect(screen.queryByRole("dialog")).toBeNull();
    gone();
  }
  expect(picked).not.toHaveBeenCalled();
});

it("moves VoiceOver to the first row that can be used", () => {
  show();
  press("Actions");
  tell("onShow");
  expect(h.focus.mock.lastCall).toEqual([expect.objectContaining({ name: "Edit" }), "focus"]);
});

it("grows from its control and shrinks back before it goes", () => {
  h.still = false;
  const picked = show();
  press("Actions");
  expect(h.timing.map(({ toValue }) => toValue)).toEqual([1]);
  expect(placed()?.style).toMatchObject({ transformOrigin: "right top" });
  press("Edit");
  // A second tap while it leaves changes nothing.
  press("Remove");
  expect(h.timing.map(({ toValue }) => toValue)).toEqual([1, 0]);
  expect(screen.getByRole("dialog")).toBeTruthy();
  act(() => h.timing[1].done?.());
  expect(screen.queryByRole("dialog")).toBeNull();
  gone();
  expect(picked).toHaveBeenCalledOnce();
});

it("opens where the control is, inside a sheet too", () => {
  h.touch = { pageX: 310, pageY: 210, screenX: 310, screenY: 270 };
  show();
  press("Actions");
  expect(placed()?.style).toMatchObject({ top: 200 + 60 + 44 + 6 });
});

it("opens at the finger when the control cannot be measured", () => {
  h.measures = false;
  h.touch = { pageX: 10, pageY: 300 };
  show();
  press("Actions");
  expect(placed()?.style).toMatchObject({ top: 306, left: 12 });
});

it("opens a long list at the value that is set", () => {
  const items = Array.from({ length: 40 }, (_, index) => ({
    id: String(index),
    label: `Zone ${index}`,
    choice: "radio" as const,
    selected: index === 30,
    onPress: vi.fn(),
  }));
  render(
    <DropdownMenu
      anchor={{ x: 0, y: 100, width: 100, height: 44 }}
      label="Zone"
      groups={[{ id: "zones", items }]}
      onClose={vi.fn()}
    />,
  );
  const lay = (label: string, y: number) => {
    const row = h.views.findLast((view) => view.accessibilityLabel === label);
    (row?.onLayout as undefined | ((event: unknown) => void))?.({ nativeEvent: { layout: { y } } });
  };
  lay("Zone 2", 80);
  expect(h.scrollTo).not.toHaveBeenCalled();
  lay("Zone 30", 1440);
  expect(h.scrollTo).toHaveBeenCalledWith({ y: 1440 - dropdownRow * 2, animated: false });
});

it("does not open while it is off", () => {
  render(
    <Dropdown label="Actions" disabled groups={groups()}>
      dots
    </Dropdown>,
  );
  press("Actions");
  expect(screen.queryByRole("dialog")).toBeNull();
});

const places: DropdownGroup[] = [
  {
    id: "workspaces",
    items: [
      { id: "mail", label: "Mail", icon: "mail", tile: "rose", here: "rose", onPress: vi.fn() },
      { id: "tasks", label: "Tasks", icon: "tasks", detail: "3 left today", onPress: vi.fn() },
    ],
  },
  {
    id: "elsewhere",
    buttons: true,
    items: [
      { id: "memory", label: "Memory", icon: "memory", onPress: vi.fn() },
      { id: "all", label: "Select", spoken: "Select messages", icon: "check", onPress: vi.fn() },
    ],
  },
];
const menuOf = (groups: DropdownGroup[]) =>
  render(
    <DropdownMenu
      anchor={{ x: 0, y: 100, width: 100, height: 44 }}
      label="Go to"
      groups={groups}
      onClose={vi.fn()}
    />,
  );

it("shows a thing's own color, where the person is, and a short note beside a name", () => {
  menuOf(places);
  expect(document.querySelector("[data-icon=mail]")?.getAttribute("title")).toBe("rose");
  expect(face("Mail")).toMatchObject({ backgroundColor: "rose 0.13" });
  expect(screen.getByRole("button", { name: "Tasks, 3 left today" })).toBeTruthy();
  cleanup();
  h.pressed = true;
  h.dark = true;
  menuOf(places);
  expect(face("Mail")).toMatchObject({ backgroundColor: "rose 0.32" });
  expect(face("Tasks, 3 left today")).toMatchObject({ backgroundColor: "pressed" });
});

it("puts one-word items side by side, and back in rows for larger text", () => {
  menuOf(places);
  expect(face("Memory")).toMatchObject({ height: 58, backgroundColor: "ink 0.05" });
  expect(face("Select messages")).toMatchObject({ height: 58 });
  cleanup();
  h.dark = true;
  menuOf(places);
  expect(face("Memory")).toMatchObject({ backgroundColor: "ink 0.08" });
  cleanup();
  h.pressed = true;
  menuOf(places);
  expect(face("Memory")).toMatchObject({ backgroundColor: "ink 0.14" });
  cleanup();
  h.window = { ...h.window, fontScale: 2 };
  menuOf(places);
  expect(face("Memory")).toMatchObject({ minHeight: dropdownRow });
});

it("sits closer in a wide browser window, where there is a pointer", () => {
  h.os = "web";
  h.window = { width: 1280, height: 800, fontScale: 1, scale: 2 };
  menuOf(places);
  expect(face("Tasks, 3 left today")).toMatchObject({ minHeight: 32 });
});
