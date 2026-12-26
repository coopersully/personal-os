import { ApiClientError } from "@personal-os/api-client";
import type { ManagedMailDecision } from "@personal-os/domain";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { managedMailKey } from "../mail/data";
import * as storage from "../mail/send-storage";
import { ownReply, publishReply, type ReplyAccess, sendManagedReply } from "./send-managed-reply";

const h = vi.hoisted(() => ({
  said: [] as string[],
  dismissed: 0,
  held: undefined as undefined | (() => Promise<void>),
  kept: new Map<string, string>(),
}));
vi.mock("../mail/data", () => ({
  managedMailKey: (owner: string) => ["mail", owner, "managed"],
}));
vi.mock("../../components/action-toast", () => ({
  dismissToast: () => {
    h.dismissed += 1;
  },
  actionToast: (title: string) => {
    const say = (options?: string | { description?: string }) => {
      const more = typeof options === "string" ? options : options?.description;
      h.said.push(more ? `${title}: ${more}` : title);
      return title;
    };
    return { loading: () => title, success: say, error: say, info: say };
  },
}));
vi.mock("./mail-asking", () => ({ heldReply: (id: string) => `reply:${id}` }));
vi.mock("../mail/held-send", () => ({
  holdSend: (_reply: unknown, send: () => Promise<void>) => {
    h.held = send;
  },
}));
vi.mock("../mail/send-storage", () => ({
  getItemAsync: vi.fn(async (key: string) => h.kept.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => void h.kept.set(key, value)),
  deleteItemAsync: vi.fn(async (key: string) => void h.kept.delete(key)),
}));

const body = "I agree.";
const decision = {
  threadId: "thread",
  sourceMessageId: "message",
  sourceThreadRevision: "2026-12-18T07:00:00.000Z",
  version: 1,
  state: "open",
  title: "Renew the lease",
  summary: "Jo needs an answer.",
  recipients: ["jo@example.test"],
  candidates: [{ id: "lease", label: "Accept", segments: [{ kind: "text", value: body }] }],
} as unknown as ManagedMailDecision;

const save = vi.fn();
const send = vi.fn();
const listMailDrafts = vi.fn();
/** Someone signed in until `signedIn` checks have passed, with the reply waiting in their queue. */
function access(signedIn = Number.POSITIVE_INFINITY) {
  const client = new QueryClient();
  client.setQueryData(managedMailKey("demo"), { decisions: [decision] });
  let checks = 0;
  const current = () => {
    checks += 1;
    return checks <= signedIn;
  };
  const api = {
    listMailDrafts,
    updateManagedMailDecision: save,
    sendManagedMailDecision: send,
  } as unknown as ReplyAccess["api"];
  return { api, client, current, owner: "demo", refresh: vi.fn(async () => {}) };
}
/** Presses Send and lets the ten seconds pass. */
async function sendIt(signedIn?: number) {
  const session = access(signedIn);
  const outcome = await sendManagedReply(session, decision, body);
  await h.held?.();
  return { outcome, session };
}
const refusal = (code: string, status: number, details?: unknown) =>
  new ApiClientError({ code, status, message: "No", ...(details ? { details } : {}) } as never);

beforeEach(() => {
  vi.clearAllMocks();
  h.said = [];
  h.dismissed = 0;
  h.held = undefined;
  h.kept.clear();
  listMailDrafts.mockResolvedValue([]);
  save.mockImplementation(async (_id, { candidates }) => ({ ...decision, version: 2, candidates }));
  send.mockImplementation(async () => ({
    ...decision,
    version: 3,
    state: "resolved",
    candidates: [ownReply(body)],
  }));
});

it("saves the exact words, sends that revision once and says so", async () => {
  const { outcome, session } = await sendIt();
  expect(outcome).toBe("held");
  expect(send).toHaveBeenCalledExactlyOnceWith("thread", {
    expectedVersion: 2,
    candidateId: "write_my_own",
    body,
  });
  expect(h.said).toEqual(["Reply sent"]);
  expect(session.refresh).toHaveBeenCalled();
  expect(h.kept.size).toBe(0);
});

describe("when the person signs out partway", () => {
  it("never reports anything to whoever signs in next, at any step", async () => {
    let finished = 0;
    for (let signedIn = 0; signedIn < 30; signedIn += 1) {
      h.said = [];
      h.held = undefined;
      h.kept.clear();
      send.mockClear();
      const { session } = await sendIt(signedIn);
      // Signed out for good by now, or every check passed and the reply went out as usual.
      if (session.current()) {
        expect(h.said).toEqual(["Reply sent"]);
        finished += 1;
      } else if (!send.mock.calls.length) expect(h.said).toEqual([]);
      expect(send.mock.calls.length).toBeLessThanOrEqual(1);
    }
    expect(finished).toBeGreaterThan(0);
    // A reply already with the server takes its own notice away.
    expect(h.dismissed).toBeGreaterThan(0);
  });

  it("says nothing about a save or a send that fails afterwards", async () => {
    save.mockRejectedValue(new Error("offline"));
    expect((await sendIt(0)).outcome).toBe("failed");
    expect(h.said).toEqual([]);
    expect(publishReply(access(0), { ...decision, version: 2 })).toBe(false);
  });
});

describe("when a send fails", () => {
  it.each([
    ["conflict", refusal("conflict", 409), "Mail changed: Check Sent Mail before retrying."],
    [
      "bad recipients",
      refusal("invalid_request", 400),
      "Reply not sent: Check the recipients and reply fields.",
    ],
    ["no access", refusal("forbidden", 403), "Reply not sent: Check your Mail access."],
    ["signed out", refusal("unauthorized", 401), "Reply not sent: Check your Mail access."],
    [
      "an answer it can't read",
      refusal("forbidden", 403, { provider: "other" }),
      "Delivery is unconfirmed: Check Sent Mail before retrying.",
    ],
    [
      "a lost connection",
      new Error("offline"),
      "Delivery is unconfirmed: Check Sent Mail before retrying.",
    ],
  ])("says what is known after %s", async (_name, error, said) => {
    send.mockRejectedValue(error);
    await sendIt();
    expect(h.said).toEqual([said]);
    // Only a refusal proves nothing left, so only then can it be sent again without checking.
    expect(h.kept.size).toBe(said.startsWith("Reply not sent") ? 0 : 1);
  });

  it("sends nothing when this device can't remember the attempt", async () => {
    vi.mocked(storage.setItemAsync).mockRejectedValueOnce(new Error("full"));
    await sendIt();
    expect(send).not.toHaveBeenCalled();
    expect(h.said).toEqual(["Reply not sent: Couldn’t save the delivery check on this device."]);
  });

  it("sends nothing when a newer reply arrived while it was held", async () => {
    const session = access();
    await sendManagedReply(session, decision, body);
    session.client.setQueryData(managedMailKey("demo"), {
      decisions: [{ ...decision, version: 5 }],
    });
    await h.held?.();
    expect(send).not.toHaveBeenCalled();
    expect(h.said).toEqual(["Mail changed: Review the latest reply before sending."]);
  });

  it("sends nothing when Mail can't say whether an earlier try went out", async () => {
    listMailDrafts.mockRejectedValue(new Error("offline"));
    expect((await sendIt()).outcome).toBe("failed");
    expect(h.held).toBeUndefined();
    expect(h.said).toEqual(["Check Mail: Check Sent Mail and open Drafts to review delivery."]);
  });
});

it("changes only the queue that is loaded, and only the reply still in it", () => {
  const session = access();
  const next = { ...decision, version: 2 };
  expect(publishReply(session, { ...next, threadId: "another" })).toBe(false);
  expect(publishReply(session, next)).toBe(true);
  expect(publishReply(session, decision)).toBe(false);
  session.client.removeQueries();
  expect(publishReply(session, next)).toBe(false);
});
