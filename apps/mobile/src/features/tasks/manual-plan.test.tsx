// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ManualPlan } from "./manual-plan";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
type Run = (
  label: string,
  action: () => Promise<unknown>,
  onSuccess?: unknown,
  onError?: unknown,
  feedback?: (value: unknown) => { message: string },
  undo?: (value: unknown) => Promise<unknown>,
) => Promise<boolean>;
const h = vi.hoisted(() => ({
  zone: vi.fn((): string | undefined => "America/Chicago"),
  list: vi.fn(),
  update: vi.fn(),
  run: vi.fn() as unknown as { mock: { calls: Parameters<Run>[] } } & Run,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => undefined,
  useAuth: () => ({ state: { user: { id: "owner", planningTimezone: h.zone() } } }),
}));
vi.mock("./data", () => ({
  useTaskApi: () => ({ listTaskWorkspace: h.list, updateTask: h.update }),
  useTaskAction: () => ({ pending: false, run: h.run }),
}));
const task = (id: string, title: string, readOnly = false) => ({
  kind: "task",
  readOnly,
  record: { id, title, revision: 3, scheduledAt: null },
});
function view(now = new Date("2026-12-06T15:00:00Z")) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ManualPlan now={now} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  h.list.mockResolvedValue({ items: [task("a", "Book dentist"), task("b", "Shared", true)] });
  h.update.mockResolvedValue({ id: "a", revision: 4 });
  (h.run as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => true);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("lists this week's unreserved tasks with the next seven days to tap", async () => {
  view();
  expect(await screen.findByText("Book dentist")).toBeVisible();
  expect(screen.queryByText("Shared")).toBeNull();
  expect(h.list).toHaveBeenCalledWith(
    expect.objectContaining({
      dueBefore: "2026-12-14T05:59:59.999Z",
      status: "open",
      kind: "task",
      reserved: "none",
    }),
  );
  expect(screen.getAllByRole("button", { name: /^Plan Book dentist for / })).toHaveLength(7);
  expect(screen.getAllByRole("button")[0]).toHaveAccessibleName("Plan Book dentist for Mon");
});

it("reserves the chosen morning through one Sonner action with an Undo that clears it", async () => {
  view();
  fireEvent.click(await screen.findByRole("button", { name: "Plan Book dentist for Tue" }));
  const [label, action, , , feedback, undo] = (h.run as unknown as ReturnType<typeof vi.fn>).mock
    .calls[0] as Parameters<Run>;
  expect(label).toBe("Planning task…");
  await action();
  // Tuesday 8 December, 09:00 in Chicago.
  expect(h.update).toHaveBeenCalledWith("a", {
    scheduledAt: "2026-12-08T15:00:00.000Z",
    expectedRevision: 3,
  });
  expect(feedback?.({})).toEqual({ message: "Planned for Tue" });
  await undo?.({ revision: 4 });
  expect(h.update).toHaveBeenLastCalledWith("a", { scheduledAt: null, expectedRevision: 4 });
  expect(screen.queryByText("Planned for Tue")).toBeNull();
});

it("stays plain when nothing is left to plan or the read fails", async () => {
  h.list.mockResolvedValue({ items: [] });
  view();
  expect(await screen.findByText("Nothing left to plan.")).toBeVisible();
  cleanup();
  h.list.mockRejectedValue(Error("offline"));
  view();
  await waitFor(() => expect(screen.getByText("Tasks are unavailable right now.")).toBeVisible());
});

it("continues past read-only pages to find a reservable task", async () => {
  h.list.mockResolvedValueOnce({ items: [task("b", "Shared", true)], nextCursor: "next" });
  view();
  expect(await screen.findByText("Book dentist")).toBeVisible();
  expect(h.list).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "next" }));
});

it("offers today before nine and keeps nine local after the spring clock change", async () => {
  view(new Date("2027-03-13T14:59:00Z"));
  const days = await screen.findAllByRole("button", { name: /^Plan Book dentist for / });
  expect(days[0]).toHaveAccessibleName("Plan Book dentist for Sat");
  fireEvent.click(screen.getByRole("button", { name: "Plan Book dentist for Sun" }));
  const run = h.run.mock.calls[0];
  if (!run) throw Error("Missing Sunday action");
  await run[1]();
  expect(h.update).toHaveBeenCalledWith("a", {
    scheduledAt: "2027-03-14T14:00:00.000Z",
    expectedRevision: 3,
  });
  expect(h.list).toHaveBeenCalledWith(
    expect.objectContaining({ dueBefore: "2027-03-20T04:59:59.999Z" }),
  );
});

it("uses UTC for the full planning window when the profile has no zone", async () => {
  h.zone.mockReturnValue(undefined);
  try {
    view(new Date("2026-12-06T09:00:00Z"));
    expect(await screen.findByRole("button", { name: "Plan Book dentist for Mon" })).toBeVisible();
    expect(h.list).toHaveBeenCalledWith(
      expect.objectContaining({ dueBefore: "2026-12-13T23:59:59.999Z" }),
    );
  } finally {
    h.zone.mockReturnValue("America/Chicago");
  }
});
