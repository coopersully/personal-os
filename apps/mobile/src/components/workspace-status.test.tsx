// @vitest-environment jsdom
import type { TodayGlance, TodayGlanceItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  glance: vi.fn(),
  problems: vi.fn(async (): Promise<unknown[]> => []),
  workspaces: undefined as string[] | undefined,
}));
vi.mock("../features/calendar/shown-zone", () => ({
  awayZone: () => "America/Chicago",
  useRereadInZone: vi.fn(),
}));
vi.mock("expo-router", () => ({ Redirect: () => null }));
vi.mock("../features/auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "owner", workspaces: h.workspaces } },
    session: {
      epoch: () => 0,
      api: () => ({ getTodayGlance: h.glance, listConnectionProblems: h.problems }),
    },
  }),
}));
vi.mock("../features/briefing/live-data", () => ({
  glanceKey: (owner: string) => ["today", owner, "glance"],
  glanceClock: () => "3:00 PM",
}));

import { useWorkspaceStatuses, workspaceStatuses } from "./workspace-status";

const item = (id: string, workspace: string) => ({ id, workspace }) as TodayGlanceItem;
const source = (workspace: string, coverage = "covered") => ({ workspace, coverage });
const glance = (change: object = {}) =>
  ({
    verdict: { kind: "clear", count: 0 },
    needsYou: [],
    nextEvent: null,
    money: null,
    sources: ["tasks", "calendar", "mail", "finances"].map((name) => source(name)),
    timeZone: "America/Chicago",
    ...change,
  }) as unknown as TodayGlance;

it("counts what needs the person once, wherever Today lists it", () => {
  expect(
    workspaceStatuses(
      glance({
        verdict: { kind: "needs_you", count: 5 },
        needsYou: [item("a", "tasks"), item("b", "mail")],
        decisions: [item("b", "mail"), item("c", "finances")],
        more: [{ workspace: "tasks", count: 2 }],
        nextEvent: { title: "Design critique", startsAt: "2026-12-23T21:00:00Z" },
      }),
      new Date("2026-12-23T12:00:00Z"),
    ),
  ).toEqual({
    index: "5 need you",
    tasks: "3 left today",
    mail: "1 needs you",
    calendar: "Design critique at 3:00 PM",
    finances: "1 needs you",
  });
});

it("names who waits, how soon the next event is and whether the money is fine", () => {
  const at = (minute: string) =>
    workspaceStatuses(
      glance({
        verdict: { kind: "needs_you", count: 2 },
        needsYou: [
          { ...item("m", "mail"), person: "Dana Reed" },
          { ...item("t", "tasks"), urgency: "decision" },
        ],
        nextEvent: { title: "Design critique", startsAt: "2026-12-23T10:30:00Z" },
        money: { text: "$180 left", verdict: "You’re okay", daily: "$18 a day" },
      }),
      new Date(`2026-12-23T${minute}:00Z`),
    );
  expect(at("09:38")).toMatchObject({
    mail: "Dana needs a reply",
    tasks: "1 needs you",
    calendar: "Design critique in 52 min",
    finances: "You’re okay, $18 a day",
  });
  expect(at("10:31").calendar).toBe("Design critique now");
});

it("is calm when clear and says nothing about a workspace it could not check", () => {
  expect(workspaceStatuses(glance({ money: { text: "On pace this month" } }))).toEqual({
    index: "Nothing needs you",
    tasks: "Nothing due",
    mail: "Nothing needs you",
    calendar: "Nothing else today",
    finances: "On pace this month",
  });
  expect(
    workspaceStatuses(
      glance({
        verdict: { kind: "stale", count: 1 },
        sources: [
          source("tasks", "failed"),
          source("mail", "stale"),
          source("finances", "not_connected"),
        ],
      }),
    ),
  ).toEqual({ finances: "Not set up yet" });
  expect(workspaceStatuses(glance({ verdict: { kind: "needs_you", count: 1 } }))).toMatchObject({
    index: "1 needs you",
    finances: "Nothing needs you",
  });
});

it("reads Today's glance only while the switcher is open", async () => {
  h.glance.mockResolvedValue(glance());
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(({ open }) => useWorkspaceStatuses(open), {
    wrapper,
    initialProps: { open: false },
  });
  expect(view.result.current).toEqual({});
  expect(h.glance).not.toHaveBeenCalled();
  view.rerender({ open: true });
  await waitFor(() => expect(view.result.current.tasks).toBe("Nothing due"));
  expect(client.getQueryCache().find({ queryKey: ["today", "owner", "glance"] })).toBeDefined();
  // The phone's own clock sets the day and its times.
  expect(h.glance).toHaveBeenCalledWith("America/Chicago");
});

it("puts what isn't arriving before what the glance could count", async () => {
  h.glance.mockResolvedValue(glance());
  h.problems.mockResolvedValueOnce([{ id: "a", workspaces: ["mail"] }]);
  const client = new QueryClient();
  const view = renderHook(() => useWorkspaceStatuses(true), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() =>
    expect(view.result.current).toMatchObject({
      mail: "New email isn’t arriving",
      tasks: "Nothing due",
    }),
  );
});

it("never asks for Today's glance on an account without Today", () => {
  h.workspaces = ["finances"];
  h.glance.mockClear();
  const view = renderHook(() => useWorkspaceStatuses(true), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    ),
  });
  expect(view.result.current).toEqual({});
  expect(h.glance).not.toHaveBeenCalled();
  h.workspaces = undefined;
});
