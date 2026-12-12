import { randomUUID } from "node:crypto";
import { approveCompleteFinanceReview, loadCompleteFinanceReview } from "@personal-os/api-client";
import { expect, it } from "vitest";
import type { Principal } from "../types.js";
import { reviewManifest, reviewManifestDigest } from "./review-manifest.js";

function fixture(count = 60, refs = 60, secondCount = count) {
  const principal: Principal = {
    actorType: "agent",
    actorId: randomUUID(),
    userId: randomUUID(),
    authorizationConnectionId: randomUUID(),
    scopes: new Set(["finances:read"]),
  };
  const items = [1, 2].map((ordinal) => ({
    ordinal,
    fingerprint: String(ordinal),
    safeChanges: Array.from({ length: ordinal === 1 ? count : secondCount }, (_, i) => ({
      entityId: null,
      entityType: "transaction",
      summary: `Change ${ordinal}.${i}`,
    })),
    sourceRefs: Array.from({ length: refs }, (_, i) => ({
      accountId: null,
      provider: "local" as const,
      remoteId: String(i),
      revision: null,
      sourceType: "local" as const,
    })),
  }));
  const changes = items.flatMap((row) => row.safeChanges).slice(0, 100);
  const sourceRefs = items.flatMap((row) => row.sourceRefs).slice(0, 100);
  const summary = {
    id: randomUUID(),
    actionKind: "maintenance_turn" as const,
    userId: principal.userId,
    status: "pending" as const,
    fingerprint: randomUUID(),
    safeChanges: changes,
    changes,
    expectedRevision: "one",
    sourceRefs,
    requestingAgentId: "fixture",
    requestedAt: new Date().toISOString(),
    rationale: "review",
    runId: null,
    assumptions: [],
    privatePayload: { itemFingerprints: ["1", "2"], manifestDigest: reviewManifestDigest(items) },
  };
  const open = (actor = principal, time = 0, id = summary.id) =>
    reviewManifest(
      { ...summary, id } as unknown as Parameters<typeof reviewManifest>[0],
      items,
      actor,
      "secret",
      new Date(time),
    );
  return { principal, summary, open, items };
}
it("binds the entire two-part preview to its caller, lifetime and candidate, including refs beyond the last change", async () => {
  const { principal, open, summary, items } = fixture(40, 60);
  const first = open().page();
  expect(first.changeCount).toBe(80);
  const cursor = first.nextCursor!;
  const proof = open().page(cursor).approvalProof!;
  expect(() => open().requireComplete(proof)).not.toThrow();
  for (const other of [
    open({ ...principal, actorId: randomUUID() }),
    open({ ...principal, authorizationConnectionId: randomUUID() }),
    open(principal, 1800000),
    open(principal, 0, randomUUID()),
  ]) {
    expect(() => other.page(cursor)).toThrow();
    expect(() => other.requireComplete(proof)).toThrow();
  }
  const api = { getFinanceReviewManifest: async (_: string, c?: string) => open().page(c) };
  const result = await loadCompleteFinanceReview(api, summary);
  expect(result.sourceRefs).toHaveLength(120);
  expect(result.manifestProof).toBe(proof);
  expect(() =>
    approveCompleteFinanceReview(
      {
        approveFinanceActionReview: async () => {
          throw Error("must not write");
        },
      },
      summary,
    ),
  ).toThrow(/full review/);
  items[1]!.sourceRefs[59]!.remoteId = "drift";
  expect(() => open()).toThrow();
});
it("serves the full 60 + 60 changes and rejects an omitted page, a replay and a switched fingerprint", async () => {
  const { summary, open } = fixture();
  const first = open().page();
  for (const second of [
    first,
    { ...first, fingerprint: "changed" },
    { ...first, changes: [], nextCursor: null },
  ]) {
    await expect(
      loadCompleteFinanceReview(
        { getFinanceReviewManifest: async (_, c) => (c ? second : first) },
        summary,
      ),
    ).rejects.toThrow();
  }
  const result = await loadCompleteFinanceReview(
    { getFinanceReviewManifest: async (_, c) => open().page(c) },
    summary,
  );
  expect(result.changes.at(-1)?.summary).toBe("Change 2.59");
  expect(() => open().requireComplete(result.manifestProof)).not.toThrow();
  expect(() => fixture(50, 50).open().requireComplete(undefined)).not.toThrow();
});

it("requires a new complete read after 31 minutes even when all 101 changes are identical", async () => {
  const { principal, summary, open } = fixture(50, 0, 51);
  let clock = 0;
  const current = () => open(principal, clock);
  const api = {
    getFinanceReviewManifest: async (_id: string, cursor?: string) => current().page(cursor),
  };
  const original = await loadCompleteFinanceReview(api, summary);
  expect(original.changes).toHaveLength(101);
  current().requireComplete(original.manifestProof);
  clock += 31 * 60_000;
  expect(() => current().requireComplete(original.manifestProof)).toThrow(/expired/);
  const refreshed = await loadCompleteFinanceReview(api, summary);
  expect(refreshed.fingerprint).toEqual(original.fingerprint);
  expect(refreshed.changes).toEqual(original.changes);
  expect(refreshed.manifestProof).not.toEqual(original.manifestProof);
  current().requireComplete(refreshed.manifestProof);
});
