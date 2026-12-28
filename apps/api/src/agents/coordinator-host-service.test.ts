import { coordinatorChannelsSchema, coordinatorHostScopes } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";

const recent = vi.hoisted(() => vi.fn());
vi.mock("./workspace-chat.js", () => ({
  workspaceChat: (_tx: unknown, _userId: string, workspace: string) => ({
    recent: () => recent(workspace),
  }),
}));

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const { coordinatorHostConfig } = await import("./coordinator-host-service.js");

describe("coordinator channel excerpts", () => {
  it("keep who answered each agent message beside the truncated text", async () => {
    recent.mockImplementation(async (workspace: string) =>
      workspace === "mail"
        ? [
            { id: A, authorKind: "person", replyTo: null, text: "x".repeat(600) },
            {
              id: B,
              authorKind: "agent",
              replyTo: A,
              author: "mail",
              answeredBy: "Mail agent on Codex",
              text: "Done.",
            },
            {
              id: C,
              authorKind: "agent",
              replyTo: null,
              author: "mail",
              answeredBy: null,
              text: "Sorted.",
            },
          ]
        : [],
    );
    const projection = await coordinatorHostConfig.readChannels?.(
      {} as Parameters<NonNullable<typeof coordinatorHostConfig.readChannels>>[0],
      {
        userId: "user",
        actorType: "agent",
        actorId: "agent",
        scopes: new Set(coordinatorHostScopes),
      },
      { requestId: "load", cutoff: new Date() },
    );
    const channels = projection?.channels;
    const mail = channels?.find((channel) => channel.workspace === "mail")?.messages;
    expect(mail).toEqual([
      { id: A, authorKind: "person", text: "x".repeat(500), truncated: true },
      {
        id: B,
        authorKind: "agent",
        author: "mail",
        answeredBy: "Mail agent on Codex",
        text: "Done.",
        truncated: false,
      },
      {
        id: C,
        authorKind: "agent",
        author: "mail",
        answeredBy: null,
        text: "Sorted.",
        truncated: false,
      },
    ]);
    expect(coordinatorChannelsSchema.parse(channels)).toEqual(channels);
  });
});
