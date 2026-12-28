// @vitest-environment jsdom
import type { TodayGlance, TodayGlanceItem } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DailyChecklist, NeedsYou, TomorrowTasks, todayDecisions } from "./needs-you";

const h = vi.hoisted(() => ({ open: vi.fn(), navigate: vi.fn() }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("expo-router", () => ({ router: { navigate: h.navigate } }));
vi.mock("../../components/icons", () => ({ Icon: ({ name }: { name: string }) => <i>{name}</i> }));
vi.mock("../../components/hold-menu", () => ({ useHoldMenu: () => ({}) }));
vi.mock("../../components/swipe-row", () => ({
  SwipeRow: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./live-data", () => ({
  openGlancePath: h.open,
  workspaceName: { mail: "Mail", tasks: "Tasks", calendar: "Calendar", finances: "Finances" },
}));
vi.mock("./today-list", () => ({
  workspaceIcon: {},
  TodaySection: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
  TodayRow: ({ title, reason }: { title: string; reason: string | null }) => (
    <p>
      {title}: {reason ?? "no reason"}
    </p>
  ),
}));
vi.mock("../mail/letter-card", () => ({
  letterWidth: 200,
  sinceWords: () => "2 days",
  LetterCard: (props: {
    from: { name: string | null; address: string };
    about: string;
    subject: string;
    hint?: string;
    wide: boolean;
    onPress: () => void;
  }) => (
    <button type="button" onClick={props.onPress}>
      {[props.from.name, props.from.address, props.about, props.subject, props.hint, props.wide]
        .map((part) => part ?? "none")
        .join(" | ")}
    </button>
  ),
}));

const item = (id: string, change: object = {}) =>
  ({
    action: "open",
    at: null,
    context: null,
    id,
    kind: "event",
    path: `/${id}`,
    reason: "Because",
    title: id,
    workspace: "calendar",
    ...change,
  }) as unknown as TodayGlanceItem;
const letter = (id: string, change: object = {}) =>
  item(id, { kind: "mail_thread", workspace: "mail", ...change });
const task = (id: string, change: object = {}) =>
  item(id, { action: "complete", kind: "task", workspace: "tasks", ...change });
const glance = (needsYou: TodayGlanceItem[], change: object = {}) =>
  ({
    agentConnected: true,
    needsYou,
    timeZone: "UTC",
    verdict: { count: needsYou.length },
    ...change,
  }) as unknown as TodayGlance;
const data = {
  complete: vi.fn(async () => {}),
  pending: false,
  toggleChecklist: vi.fn(async () => {}),
};
const props = { data: data as never, bleed: 20 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-26T09:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("asks only the choices a connected agent put in the review queue", () => {
  const choice = { action: "yes_no", kind: "decision", path: "/reviews" };
  const asked = item("clash", choice);
  const rows = [
    asked,
    item("money", { ...choice, workspace: "finances" }),
    item("elsewhere", { ...choice, path: "/calendar" }),
    item("plain"),
  ];
  expect(todayDecisions(glance(rows))).toEqual([asked]);
  expect(todayDecisions(glance([], { decisions: rows }))).toEqual([asked]);
  expect(todayDecisions(glance(rows, { agentConnected: false }))).toEqual([]);
});

it("shows nothing when nothing needs the person", () => {
  const { container } = render(<NeedsYou glance={glance([])} {...props} />);
  expect(container).toBeEmptyDOMElement();
});

it("gives one letter the whole width and says when it is due", () => {
  const one = letter("Lease", {
    person: "Rosa",
    personAddress: "rosa@example.test",
    at: "2026-12-24T09:00:00Z",
    actBy: "2026-12-26T17:00:00Z",
  });
  const view = render(<NeedsYou glance={glance([one])} {...props} />);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Rosa | rosa@example.test | 2 days · due today | Lease | Because | true",
    }),
  );
  expect(h.open).toHaveBeenCalledWith("/Lease");
  // Without an agent, no reason is claimed. A sender may be only an address, or not known at all.
  view.rerender(
    <NeedsYou
      glance={glance([letter("Lease", { person: "a@b.test" }), letter("Bill")], {
        agentConnected: false,
      })}
      {...props}
    />,
  );
  expect(screen.getByText("a@b.test | a@b.test | | Lease | none | false")).toBeInTheDocument();
  expect(screen.getByText("none | | | Bill | none | false")).toBeInTheDocument();
});

it("checks off a task at the tap and opens the circle again once it has settled", async () => {
  let settle: () => void = () => {};
  data.complete.mockReturnValueOnce(
    new Promise((resolve) => {
      settle = () => resolve();
    }),
  );
  const due = task("Call", { urgency: "timed_today", at: "2026-12-26T10:30:00Z" });
  const late = task("Renew", { urgency: "overdue", context: "Was due Sunday" });
  render(
    <NeedsYou
      glance={glance([due, late, item("Dentist")], { more: [{ workspace: "tasks", count: 4 }] })}
      {...props}
    />,
  );
  expect(screen.getByText("10:30")).toBeInTheDocument();
  expect(screen.getByText("Was due Sunday")).toBeInTheDocument();
  expect(screen.getByText("Dentist: Because")).toBeInTheDocument();
  const circle = screen.getByLabelText("Complete Call");
  fireEvent.click(circle);
  expect(data.complete).toHaveBeenCalledWith(due);
  expect(circle).toBeChecked();
  await act(async () => settle());
  expect(circle).not.toBeChecked();
  fireEvent.click(screen.getByText("4 more in Tasks"));
  expect(h.navigate).toHaveBeenCalledWith("/tasks?view=today");
});

it("counts the rest when an older server cannot say where they are", () => {
  render(<NeedsYou glance={glance([task("Call")], { verdict: { count: 3 } })} {...props} />);
  expect(screen.getByText("2 more in your workspaces")).toBeInTheDocument();
});

it("checks the daily list in place and finishes tomorrow's tasks tonight", () => {
  const { container, rerender } = render(<DailyChecklist items={[]} data={props.data} />);
  expect(container).toBeEmptyDOMElement();
  const done = { id: "water", title: "Water", done: true, path: "/tasks?task=water" };
  rerender(<DailyChecklist items={[done] as never} data={props.data} />);
  fireEvent.click(screen.getByLabelText("Reopen Water"));
  expect(data.toggleChecklist).toHaveBeenCalledWith(done);
  cleanup();
  const row = (recordId: string, kind: string, path: string) => ({
    at: "2026-12-27T08:15:00Z",
    kind,
    path,
    recordId,
    title: recordId,
  });
  render(
    <TomorrowTasks
      items={
        [
          row("Pack", "planned", "/tasks?task=pack"),
          row("Pills", "due", "/tasks?reminder=pills"),
          row("Yoga", "event", "/calendar"),
        ] as never
      }
      timeZone="UTC"
      data={props.data}
    />,
  );
  expect(screen.getByLabelText("Pack, Planned for 8:15")).toBeInTheDocument();
  expect(screen.getByLabelText("Yoga, 8:15")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Complete Pills"));
  expect(data.complete).toHaveBeenLastCalledWith({ kind: "reminder", recordId: "Pills" });
  fireEvent.click(screen.getByLabelText("Complete Pack"));
  expect(data.complete).toHaveBeenLastCalledWith({ kind: "task", recordId: "Pack" });
});
