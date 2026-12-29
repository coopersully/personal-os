import { ApiClientError } from "@personal-os/api-client";
import { dateIn } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  appliedTransaction,
  confirmedRejection,
  describeTally,
  financeUndo,
  financeWriteFailure,
  parseAmount,
  parseBalance,
  rejectionReason,
  revisionConflict,
  tallyCategorizations,
  trackingStopped,
} from "./mutations";

const transaction = { id: "t", updatedAt: "2026-11-07T00:00:00Z" };
it("only treats authoritative application as saved", () => {
  expect(appliedTransaction(transaction)).toBe(transaction);
  expect(appliedTransaction({ status: "applied", result: transaction })).toBe(transaction);
  expect(appliedTransaction({ status: "pending_review" })).toBeNull();
  expect(appliedTransaction({ status: "needs_input" })).toBeNull();
});
it("only treats a definitive client rejection as proof nothing was written", () => {
  const rejection = (status: number) =>
    new ApiClientError({ code: "error", message: "rejected", status });
  expect(confirmedRejection(rejection(409))).toBe(true);
  expect(confirmedRejection(rejection(422))).toBe(true);
  expect(confirmedRejection(rejection(408))).toBe(false);
  expect(confirmedRejection(rejection(503))).toBe(false);
  expect(confirmedRejection(new Error("offline"))).toBe(false);
});
it("only releases an unconfirmed key when the server reports the original write failed", () => {
  const refusal = (status: number, message: string) =>
    new ApiClientError({ code: "conflict", message, status });
  const retired = "That Finance mutation previously failed; use a new idempotency key to retry.";
  expect(confirmedRejection(refusal(409, retired), true)).toBe(true);
  expect(
    confirmedRejection(refusal(409, "That Finance mutation is already in progress."), true),
  ).toBe(false);
  expect(confirmedRejection(refusal(409, "A different correction previously failed."), true)).toBe(
    false,
  );
  expect(confirmedRejection(refusal(429, retired), true)).toBe(false);
  expect(confirmedRejection(new Error("offline"), true)).toBe(false);
});
it("reads exact balances and keeps blank distinct from invalid", () => {
  expect(parseBalance(" 2,400.50 ")).toBe(2400.5);
  expect(parseBalance("-12")).toBe(-12);
  expect(parseBalance("  ")).toBeNull();
  expect(parseBalance("12.345")).toBeUndefined();
  expect(parseBalance("twelve")).toBeUndefined();
});
it("never reads a balance's comma decimal as a hundred times its value", () => {
  for (const text of ["12,50", "-12,50", "1,2", "1234,5", "12,345,6", ",50"])
    expect(parseBalance(text), text).toBeUndefined();
  expect(parseBalance("1,250")).toBe(1250);
  expect(parseBalance("-12,345,678.9")).toBe(-12345678.9);
});
it("recognizes accounts whose tracking already stopped", () => {
  expect(
    trackingStopped({ synchronization: { failureCode: "finance_account_disconnected" } }),
  ).toBe(true);
  expect(trackingStopped({ synchronization: { failureCode: null } })).toBe(false);
  expect(trackingStopped({})).toBe(false);
});
it("reads only exact amounts above zero", () => {
  expect(parseAmount(" 1,250.5 ")).toBe(1250.5);
  expect(parseAmount("12.50")).toBe(12.5);
  expect(parseAmount("0")).toBeUndefined();
  expect(parseAmount("-4")).toBeUndefined();
  expect(parseAmount("4.999")).toBeUndefined();
  expect(parseAmount("")).toBeUndefined();
});
it("never reads a comma decimal as a hundred times its value", () => {
  // A comma is only thousands grouping; anything else is corrected, not guessed.
  expect(parseAmount("12,50")).toBeUndefined();
  expect(parseAmount("1,2")).toBeUndefined();
  expect(parseAmount("1,25")).toBeUndefined();
  expect(parseAmount(",50")).toBeUndefined();
  expect(parseAmount("12,345,6")).toBeUndefined();
  expect(parseAmount("1,250")).toBe(1250);
  expect(parseAmount("12,345,678.9")).toBe(12345678.9);
});
it("rejects a negative amount in every spelling; direction carries the sign", () => {
  expect(parseAmount("-12.50")).toBeUndefined();
  expect(parseAmount("−12.50")).toBeUndefined();
  expect(parseAmount("- 1,250")).toBeUndefined();
  expect(parseAmount("(12.50)")).toBeUndefined();
  expect(parseAmount("-0")).toBeUndefined();
});
it("uses the planning timezone's calendar date, not the device's or UTC's", () => {
  const lateEvening = new Date("2026-11-04T03:30:00Z");
  expect(dateIn("America/New_York", lateEvening)).toBe("2026-11-03");
  expect(dateIn("Asia/Tokyo", lateEvening)).toBe("2026-11-04");
});
it("never counts an unreported or unapplied categorization as applied", () => {
  const result = (transactionId: string, status: string, applied: boolean, code?: string) => ({
    transactionId,
    status,
    applied,
    error: code ? { code } : null,
  });
  const tally = tallyCategorizations(
    ["a", "b", "c", "d", "e", "f"],
    [
      result("a", "applied", true),
      result("b", "review_required", false),
      result("c", "failed", false, "conflict"),
      result("d", "failed", false, "invalid_request"),
      // Reported as applied but not confirmed applied: not a success.
      result("e", "applied", false),
    ],
  );
  expect(tally).toEqual({ applied: 1, review: 1, changed: 1, failed: 2, unconfirmed: 1 });
  expect(describeTally(tally)).toBe(
    "1 sent to review, 1 changed elsewhere, 2 not changed, 1 unconfirmed",
  );
  expect(describeTally({ applied: 2, review: 0, changed: 0, failed: 0, unconfirmed: 0 })).toBe("");
});
it("appends the server's reason for a refusal only when it gave one", () => {
  expect(rejectionReason({ message: " Profile is incomplete. " })).toBe(" Profile is incomplete.");
  expect(rejectionReason({ message: "  " })).toBe("");
  expect(rejectionReason({})).toBe("");
});

it("classifies a failed Finance write by what it proves about the record", () => {
  const error = (status: number) => new ApiClientError({ code: "x", message: "", status });
  for (const [status, failure] of [
    [401, "revoked"],
    [403, "revoked"],
    [409, "conflict"],
    [404, "gone"],
    [410, "gone"],
    [400, "rejected"],
    [422, "rejected"],
    [429, "rejected"],
    [408, "unknown"],
    [500, "unknown"],
    [503, "unknown"],
  ] as const)
    expect(financeWriteFailure(error(status)), String(status)).toBe(failure);
  expect(financeWriteFailure(new Error("offline"))).toBe("unknown");
  expect(financeWriteFailure(new DOMException("aborted", "AbortError"))).toBe("unknown");
});

it("treats a conflict as a revision change only when it reports the current revision", () => {
  const conflict = (details?: unknown) =>
    new ApiClientError({ code: "conflict", message: "", status: 409, details });
  expect(revisionConflict(conflict({ currentUpdatedAt: "2026-11-12T08:00:00.000Z" }))).toBe(true);
  // Reimbursement evidence and other guards return 409 for a current revision.
  expect(revisionConflict(conflict())).toBe(false);
  expect(revisionConflict(conflict({ currentUpdatedAt: 5 }))).toBe(false);
  expect(
    revisionConflict(
      new ApiClientError({
        code: "x",
        message: "",
        status: 422,
        details: { currentUpdatedAt: "2026-11-12T08:00:00.000Z" },
      }),
    ),
  ).toBe(false);
  expect(revisionConflict(new Error("offline"))).toBe(false);
});

it("classifies a Finance Undo by what its write proves", async () => {
  const conflict = new ApiClientError({ code: "conflict", message: "Changed", status: 409 });
  const denied = new ApiClientError({ code: "forbidden", message: "No", status: 403 });
  await expect(financeUndo(async () => true)).resolves.toBe("undone");
  await expect(financeUndo(async () => false)).resolves.toBe("failed");
  await expect(financeUndo(() => Promise.reject(conflict))).resolves.toBe("refused");
  const changed = new ApiClientError({
    code: "conflict",
    message: "Changed",
    status: 409,
    details: { currentUpdatedAt: "2026-11-12T08:00:00.000Z" },
  });
  await expect(financeUndo(() => Promise.reject(changed))).resolves.toBe("changed");
  await expect(financeUndo(() => Promise.reject(denied))).resolves.toBe("refused");
  await expect(financeUndo(() => Promise.reject(new Error("offline")))).resolves.toBe("failed");
});
