import type { Database } from "@personal-os/database";
import type { Principal } from "../types.js";
import { receiptAccess } from "./receipt-access.js";

const now = new Date("2026-12-26T12:00:00Z");
const later = new Date("2026-12-26T13:00:00Z");
const read = ["finances:read", "mail:read"];

/** Answers each select in turn: the caller's session or token first, then the Mail accounts. */
function answering(...results: unknown[][]) {
  const where = vi.fn(async () => results.shift() ?? []);
  return { select: () => ({ from: () => ({ where }) }) } as unknown as Database;
}
const person = (change: Partial<Principal> = {}) =>
  ({
    actorId: "person",
    actorType: "user",
    scopes: new Set(read),
    sessionId: "session",
    userId: "person",
    ...change,
  }) as Principal;
const agent = (change: Partial<Principal> = {}) =>
  person({
    actorId: "token",
    actorType: "agent",
    authorizationConnectionId: "connection",
    ...change,
  });
const token = {
  authorizationConnectionId: "connection",
  expiresAt: null as Date | null,
  revokedAt: null as Date | null,
  scopes: read,
};
const check = (db: Database, principal: Principal, ids = ["mail"]) =>
  receiptAccess(db, principal, ids, () => now);
const denied = { code: "forbidden" };

it("lets a signed-in person and a connected agent read receipts from their own Mail", async () => {
  await expect(check(answering([{ expiresAt: later }], [{ id: "mail" }]), person())).resolves.toBe(
    true,
  );
  await expect(
    check(answering([{ ...token, expiresAt: later }], [{ id: "mail" }]), agent()),
  ).resolves.toBe(true);
  await expect(check(answering([token], []), agent())).resolves.toBe(false);
});

it.each([
  ["cannot read Finances", { scopes: new Set(["mail:read"]) }],
  ["cannot read Mail", { scopes: new Set(["finances:read"]) }],
  ["acts for someone else", { actorId: "other" }],
  ["has no session", { sessionId: undefined }],
])("refuses a person who %s", async (_case, change) => {
  await expect(
    check(answering([{ expiresAt: later }]), person(change as Partial<Principal>)),
  ).rejects.toMatchObject(denied);
});

it.each([
  ["ended", []],
  ["expired", [{ expiresAt: now }]],
])("refuses a session that has %s", async (_case, rows) => {
  await expect(check(answering(rows), person())).rejects.toMatchObject(denied);
});

it.each([
  ["is gone", []],
  ["moved to another connection", [{ ...token, authorizationConnectionId: "other" }]],
  ["was revoked", [{ ...token, revokedAt: now }]],
  ["expired", [{ ...token, expiresAt: now }]],
  ["lost Finances", [{ ...token, scopes: ["mail:read"] }]],
  ["lost Mail", [{ ...token, scopes: ["finances:read"] }]],
])("refuses an agent whose access %s", async (_case, rows) => {
  await expect(check(answering(rows), agent())).rejects.toMatchObject(denied);
});

it("refuses an agent without a connection, and a missing or repeated account", async () => {
  const { authorizationConnectionId: _, ...unconnected } = agent();
  await expect(check(answering([token]), unconnected as Principal)).rejects.toMatchObject(denied);
  for (const ids of [[], ["mail", "mail"]])
    await expect(check(answering([token]), agent(), ids)).rejects.toMatchObject({
      code: "invalid_request",
    });
});
