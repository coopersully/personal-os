// @vitest-environment jsdom
/** The largest accessibility text sizes: words stay whole and counts stay inside their circles. */
import type { MailThreadSummary } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SenderAvatar } from "../features/mail/sender-avatar";
import { ThreadRow } from "../features/mail/thread-row";
import { PageRow } from "../features/tasks/page-parts";
import { RecordRow } from "./record-row";
import { RoundButton } from "./round-button";
import { Segments } from "./segments";
import { SettingLabel } from "./settings-row-content";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Styled = PropsWithChildren<{
  style?: unknown;
  numberOfLines?: number;
  maxFontSizeMultiplier?: number;
  accessibilityLabel?: string;
}>;
const h = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  const flat = (style: unknown): object =>
    Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : ((style || {}) as object);
  return {
    ...native,
    Platform: { OS: "ios" },
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: h.fontScale, scale: 3 }),
    Text: ({ children, style, numberOfLines, maxFontSizeMultiplier }: Styled) => (
      <span
        data-style={JSON.stringify(flat(style))}
        data-lines={numberOfLines}
        data-cap={maxFontSizeMultiplier}
      >
        {children}
      </span>
    ),
    Pressable: ({ children, style, accessibilityLabel }: Styled) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        data-style={JSON.stringify(
          flat(typeof style === "function" ? style({ pressed: false }) : style),
        )}
      >
        {children}
      </button>
    ),
  };
});
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 34 }) }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("./glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("./row-actions", () => ({
  RowActions: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../features/auth/context", () => ({ useOptionalAuth: () => null }));
vi.mock("../features/tasks/habit-data", () => ({ useHabits: () => ({}) }));
vi.mock("../features/tasks/goal-data", () => ({ useGoals: () => ({}) }));

beforeEach(() => {
  h.fontScale = 3.1;
});
afterEach(cleanup);
const styleOf = (element: HTMLElement) => JSON.parse(element.dataset.style ?? "{}");

it("keeps a tab's name on one line and stops its growth", () => {
  render(<Segments value="Next" options={["Next", "Projects"]} onChange={vi.fn()} />);
  expect(screen.getByText("Projects").dataset).toMatchObject({ lines: "1", cap: "1.3" });
});

it("keeps a count inside its badge and an initial inside its circle", () => {
  render(<RoundButton icon="add" label="Ask" workspace="tasks" badge="12" onPress={vi.fn()} />);
  expect(screen.getByText("12").dataset).toMatchObject({ lines: "1", cap: "1.2" });
  render(<SenderAvatar from={{ name: "Robin", address: "robin@gmail.com" }} />);
  expect(screen.getByText("R").dataset.cap).toBe("1");
});

const thread = {
  id: "thread",
  subject: "Plans",
  snippet: "See you there",
  from: { name: "Robin Example", address: "robin@gmail.com" },
  receivedAt: "2026-10-01T12:00:00Z",
  unread: true,
  starred: false,
  labels: [],
} as unknown as MailThreadSummary;
it("moves a message's date below the sender only at large sizes", () => {
  const row = <ThreadRow thread={thread} actions={[]} onOpen={vi.fn()} />;
  const sharesLine = () => {
    const name = screen.getByText("Robin Example");
    return /Oct|\d/.test(name.parentElement?.textContent ?? "");
  };
  const view = render(row);
  expect(sharesLine()).toBe(false);
  expect(screen.getByText("Robin Example").dataset.lines).toBe("2");
  h.fontScale = 1;
  view.rerender(<div>{row}</div>);
  expect(sharesLine()).toBe(true);
});

it("gives names and labels room for a whole word", () => {
  render(<RecordRow title="Merchant" value="$1,200.00" leading={null} />);
  expect(styleOf(screen.getByText("Merchant")).flexBasis).toBeCloseTo(160);
  render(<SettingLabel>Notifications</SettingLabel>);
  expect(styleOf(screen.getByText("Notifications")).minWidth).toBe(170);
  // At the usual size too: on a 320px phone a long value broke "Timezone" into "Tim/ezo/ne".
  h.fontScale = 1;
  render(<SettingLabel>Timezone</SettingLabel>);
  expect(styleOf(screen.getByText("Timezone")).minWidth).toBe(79);
  render(<RecordRow title="Groceries" value="$1,200.00" leading={null} />);
  expect(styleOf(screen.getByText("Groceries")).flexBasis).toBe(100);
});

it("puts a row's value under its title only at large sizes", () => {
  const row = <PageRow title="Remember the milk" value="Tomorrow" />;
  const view = render(row);
  const title = screen.getByText("Remember the milk");
  expect(title.dataset.cap).toBe("1.6");
  expect(title.parentElement?.contains(screen.getByText("Tomorrow"))).toBe(true);
  h.fontScale = 1;
  view.rerender(<div>{row}</div>);
  const small = screen.getByText("Remember the milk");
  expect(small.parentElement?.contains(screen.getByText("Tomorrow"))).toBe(false);
});
