// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import type { Calendar, CalendarEvent, User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EventDialog, editorInstanceKey } from "../../app";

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

type ToastOptions = {
  id: string;
  description?: string;
  action?: { label: string; onClick: () => void };
};
const lastError = () => h.toast.error.mock.calls.at(-1) as unknown as [string, ToastOptions];

it("locks an unconfirmed save and rereads through Reload instead of resending the draft", async () => {
  h.api.updateEvent.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const { close } = open();
  fireEvent.change(field("Event"), { target: { value: "Planning (late)" } });
  save();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  const [title, options] = lastError();
  expect(title).toBe("Couldn’t confirm the event was saved.");
  expect(options.description).toContain("could repeat the change at your provider");
  expect(options.description).not.toMatch(/safe/i);
  expect(close).not.toHaveBeenCalled();
  // A provider write whose local commit failed would pass the same revision check again.
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  expect(field("Event").value).toBe("Planning (late)");

  h.api.getEvent.mockResolvedValue({
    ...opened,
    title: "Planning (late)",
    updatedAt: "2026-12-02T00:00:00.000Z",
  });
  await act(async () => options.action?.onClick());
  await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
  expect(h.api.getEvent).toHaveBeenCalledWith(opened.id);
  expect(h.api.updateEvent).toHaveBeenCalledOnce();
  expectNoInlineResult();
});

it("keeps Reload when a conflict's reread fails, until a reread succeeds", async () => {
  h.api.updateEvent.mockRejectedValueOnce(refused(409, "changed"));
  h.api.getEvent.mockRejectedValueOnce(new TypeError("offline"));
  open();
  fireEvent.change(field("Event"), { target: { value: "Planning (phone)" } });
  save();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  let [title, options] = lastError();
  expect(title).toBe("This event changed elsewhere.");
  expect(options.action?.label).toBe("Reload event");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

  // Still unreadable: the draft stays locked and Reload is offered again.
  h.api.getEvent.mockRejectedValueOnce(new TypeError("offline"));
  await act(async () => options.action?.onClick());
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
  [title, options] = lastError();
  expect(title).toBe("Couldn’t reload this event.");
  expect(options.action?.label).toBe("Reload event");
  expect(field("Event").value).toBe("Planning (phone)");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

  h.api.getEvent.mockResolvedValueOnce(elsewhere);
  await act(async () => options.action?.onClick());
  await waitFor(() => expect(field("Event").value).toBe("Planning (desk)"));
  expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
});

it("locks a multi-calendar update that stopped part way", async () => {
  h.api.updateEvent.mockRejectedValueOnce(
    refused(403, "Refused", {
      partialEffect: "provider_event_updated",
      completedEffects: [{ action: "update", role: "source" }],
      pendingEffects: [{ action: "update", role: "block" }],
    }),
  );
  open();
  save();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  const [title, options] = lastError();
  expect(title).toBe("Only part of this change reached your calendars.");
  expect(options.action?.label).toBe("Reload event");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
});

it("marks the field an edit rejection names, with the one Sonner toast", async () => {
  h.api.updateEvent.mockRejectedValueOnce(
    new ApiClientError({
      code: "invalid_request",
      message: "Invalid request",
      status: 400,
      details: [{ path: ["title"], code: "too_big", maximum: 500, origin: "string" }],
    }),
  );
  open();
  save();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  expect(lastError()[0]).toBe("Couldn’t save this event. Check the entered values and try again.");
  await waitFor(() => expect(field("Event")).toHaveAttribute("aria-invalid", "true"));
  expect(screen.getByText("Enter no more than 500 characters.")).toBeInTheDocument();
  expect(h.toast.error).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
});

it("gives a quick-add its own dialog instead of saving onto the event being edited", async () => {
  h.api.createEvent.mockResolvedValue({ ...opened, id: "new" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], user);
  const editing = { kind: "event", event: opened, mode: "edit" };
  const quickAdd = { kind: "event" };
  const dialog = (editor: { kind: string; event?: CalendarEvent }) => (
    <QueryClientProvider client={client}>
      <EventDialog
        key={editorInstanceKey(editor)}
        calendars={[calendar]}
        close={vi.fn()}
        event={editor.event}
        user={user}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(dialog(editing));
  expect(field("Event").value).toBe("Planning");
  rerender(dialog(quickAdd));
  expect(editorInstanceKey(quickAdd)).not.toBe(editorInstanceKey(editing));
  expect(editorInstanceKey(editing)).toBe(editorInstanceKey(editing));
  expect(field("Event").value).toBe("");
  fireEvent.change(field("Event"), { target: { value: "Quick add" } });
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));
  await waitFor(() => expect(h.api.createEvent).toHaveBeenCalledOnce());
  expect(h.api.createEvent.mock.calls[0]?.[0]).toMatchObject({ title: "Quick add" });
  expect(h.api.updateEvent).not.toHaveBeenCalled();
});
