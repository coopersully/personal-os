// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import type { Calendar, CalendarEvent, User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EventDialog } from "../../app";

const h = vi.hoisted(() => ({
  api: {
    getWorkspaceSettings: vi.fn(),
    getDomainProfile: vi.fn(),
    updateEvent: vi.fn(),
    getEvent: vi.fn(),
    createEvent: vi.fn(),
  },
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("../../api.js", () => ({ api: h.api }));
vi.mock("../../api", () => ({ api: h.api }));
vi.mock("sonner", async (actual) => ({
  ...(await actual<typeof import("sonner")>()),
  toast: h.toast,
}));

const user = { id: "owner", planningTimezone: "UTC" } as User;
const calendar = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Work",
  provider: "google",
  isWritable: true,
} as Calendar;
const opened = {
  id: "11111111-1111-4111-8111-111111111111",
  calendarId: calendar.id,
  provider: "google",
  title: "Planning",
  notes: null,
  location: "Studio",
  startsAt: "2026-12-07T15:00:00.000Z",
  endsAt: "2026-12-07T16:00:00.000Z",
  timezone: "UTC",
  allDay: false,
  blocks: [],
  recurrence: [],
  status: "confirmed",
  updatedAt: "2026-12-01T00:00:00.000Z",
} as unknown as CalendarEvent;
const elsewhere = {
  ...opened,
  title: "Planning (desk)",
  location: "Room 9",
  updatedAt: "2026-12-01T00:05:00.000Z",
} as CalendarEvent;
const refused = (status: number, message: string, details?: unknown) =>
  new ApiClientError({ code: "x", message, status, details });

function open(close = vi.fn(), onSaved = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], user);
  render(
    <QueryClientProvider client={client}>
      <EventDialog
        calendars={[calendar]}
        close={close}
        event={opened}
        onSaved={onSaved}
        user={user}
      />
    </QueryClientProvider>,
  );
  return { close, onSaved };
}
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
const expectNoInlineResult = () => {
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText(/changed elsewhere|Couldn’t confirm|Waiting for/)).toBeNull();
};

beforeEach(() => {
  vi.clearAllMocks();
  h.api.getWorkspaceSettings.mockResolvedValue({ revision: 1, preferences: {} });
  h.api.getDomainProfile.mockResolvedValue(null);
});
afterEach(cleanup);

it("sends only the changed fields with the opened revision and returns the saved record", async () => {
  const saved = { ...opened, location: "Cafe", updatedAt: "2026-12-01T00:01:00.000Z" };
  h.api.updateEvent.mockResolvedValue(saved);
  const { close, onSaved } = open();
  fireEvent.change(field("Location"), { target: { value: "Cafe" } });
  save();
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(h.api.updateEvent).toHaveBeenCalledWith(opened.id, {
    title: "Planning",
    location: "Cafe",
    expectedUpdatedAt: opened.updatedAt,
    expectedBlockUpdatedAtById: {},
  });
  expect(onSaved).toHaveBeenCalledWith(saved);
  expect(h.toast.loading).toHaveBeenCalledWith("Saving event…");
  expect(h.toast.success).toHaveBeenCalledWith("Event saved.", { id: "toast-1" });
});

it("keeps the typed draft after a stale save and reloads only when the person asks", async () => {
  // Another session saved first: this save carries the older revision and is refused.
  h.api.updateEvent.mockRejectedValueOnce(
    refused(409, "The calendar event changed since it was loaded."),
  );
  h.api.getEvent.mockResolvedValue(elsewhere);
  const { close } = open();
  fireEvent.change(field("Event"), { target: { value: "Planning (phone)" } });
  save();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  const [title, options] = h.toast.error.mock.calls[0] as unknown as [
    string,
    { id: string; description: string; action: { label: string; onClick: () => void } },
  ];
  expect(title).toBe("This event changed elsewhere.");
  expect(options.id).toBe("toast-1");
  expect(options.description).toContain("Your changes are still in the form");
  expect(options.action.label).toBe("Reload event");
  expect(close).not.toHaveBeenCalled();
  expect(field("Event").value).toBe("Planning (phone)");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  expectNoInlineResult();

  act(() => options.action.onClick());
  await waitFor(() => expect(field("Event").value).toBe("Planning (desk)"));
  expect(field("Location").value).toBe("Room 9");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  h.api.updateEvent.mockResolvedValue({ ...elsewhere, title: "Planning (phone)" });
  fireEvent.change(field("Event"), { target: { value: "Planning (phone)" } });
  save();
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(h.api.updateEvent).toHaveBeenLastCalledWith(opened.id, {
    title: "Planning (phone)",
    expectedUpdatedAt: elsewhere.updatedAt,
    expectedBlockUpdatedAtById: {},
  });
});

it("leaves a provider refusal editable with one Sonner error", async () => {
  h.api.updateEvent.mockRejectedValueOnce(refused(403, "This calendar is read-only."));
  const { close } = open();
  save();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  expect(h.toast.error.mock.calls[0]?.[1]).toMatchObject({ id: "toast-1" });
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("is honest when the provider has the change but nohmi has not recorded it", async () => {
  h.api.updateEvent.mockRejectedValueOnce(
    refused(503, "A Calendar provider mutation failed.", {
      partialEffect: "provider_event_updated",
    }),
  );
  const { close, onSaved } = open();
  fireEvent.change(field("Location"), { target: { value: "Cafe" } });
  save();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Waiting for your calendar to confirm.",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
  expect(field("Location").value).toBe("Cafe");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  expectNoInlineResult();
});

it("never claims success for an unconfirmed save and keeps the revision for a safe retry", async () => {
  h.api.updateEvent.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { close } = open();
  fireEvent.change(field("Event"), { target: { value: "Planning (late)" } });
  save();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t confirm the event was saved.",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
  expect(close).not.toHaveBeenCalled();
  h.api.updateEvent.mockRejectedValueOnce(refused(409, "changed"));
  h.api.getEvent.mockResolvedValue({
    ...opened,
    title: "Planning (late)",
    updatedAt: "2026-12-02T00:00:00.000Z",
  });
  save();
  // The first attempt did land: the retry is refused as a conflict, not applied twice.
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith(
      "This event changed elsewhere.",
      expect.anything(),
    ),
  );
  expect(h.api.updateEvent).toHaveBeenLastCalledWith(
    opened.id,
    expect.objectContaining({ expectedUpdatedAt: opened.updatedAt }),
  );
});
