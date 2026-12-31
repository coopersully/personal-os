import type { PersonalOsApiClient } from "@personal-os/api-client";
import { expect, it, vi } from "vitest";
import { channelRecords, channelSetup, readChannel, sendToChannel } from "./channel";

vi.mock("../../components/chat/voice", () => ({}));
vi.mock("../settings/turn-on-path", () => ({ turnOnPath: (keys: string[]) => `/on/${keys}` }));

const page = {
  queued: 1,
  messages: [{ id: "a", text: "Hi", direction: "inbound", createdAt: "2026-03-02T12:00:00Z" }],
};
const api = {
  getManagerConversation: vi.fn(async () => ({ ...page, ready: false, thinking: true })),
  getTasksChat: vi.fn(async () => page),
  getCalendarChat: vi.fn(async () => ({ ...page, before: "older" })),
  postManagerMessage: vi.fn(),
  sendTasksChat: vi.fn(),
  sendCalendarChat: vi.fn(),
};
const client = api as unknown as PersonalOsApiClient;

it("reads every chat in one shape", async () => {
  const tasks = await readChannel(client, "tasks", "UTC", "cursor");
  expect(api.getTasksChat).toHaveBeenCalledWith("cursor");
  expect(tasks).toMatchObject({ ready: true, thinking: false, queued: 1, before: null });
  expect(tasks.messages[0]).toEqual({
    id: "a",
    text: "Hi",
    direction: "inbound",
    at: "2026-03-02T12:00:00Z",
  });
  expect(await readChannel(client, "calendar", "UTC", undefined)).toMatchObject({
    before: "older",
  });
  expect(await readChannel(client, "mail", "UTC", undefined)).toMatchObject({ thinking: true });
  expect(api.getManagerConversation).toHaveBeenCalledWith("UTC", undefined, "mail");
  api.getManagerConversation.mockResolvedValueOnce({
    ready: true,
    thinking: false,
    queued: 0,
    messages: [{ id: "b", text: "Yes", direction: "outbound", occurredAt: "then" }],
  } as never);
  expect((await readChannel(client, "coordinator", "UTC", undefined)).messages).toEqual([
    { id: "b", text: "Yes", direction: "outbound", at: "then" },
  ]);
});

it("sends each message to its own chat", () => {
  const message = { id: "a", text: "Hi", recordOnly: true };
  sendToChannel(client, "tasks", message);
  sendToChannel(client, "calendar", message);
  expect(api.sendTasksChat).toHaveBeenCalledWith("a", "Hi");
  expect(api.sendCalendarChat).toHaveBeenCalledWith("a", "Hi");
  sendToChannel(client, "mail", message);
  expect(api.postManagerMessage).toHaveBeenLastCalledWith({
    id: "a",
    text: "Hi",
    workspace: "mail",
  });
  sendToChannel(client, "coordinator", message);
  expect(api.postManagerMessage).toHaveBeenLastCalledWith(message);
});

it("sends the person to the right setup and opens only records that have a page", () => {
  expect(channelSetup("coordinator")).toBe("/settings/agents");
  expect(channelSetup("tasks")).toBe("/on/tasks");
  expect(channelRecords({})).toEqual([]);
  expect(
    channelRecords({
      recordRefs: [
        { kind: "reminder", id: "r" },
        { kind: "calendar_event", id: "e" },
        { kind: "mystery", id: "m" },
      ],
    }).map(({ label, href }) => [label, href]),
  ).toEqual([
    ["Open reminder", { pathname: "/task-editor", params: { kind: "reminder", id: "r" } }],
    ["Open event", { pathname: "/calendar-event", params: { id: "e" } }],
  ]);
});
