import { expect, it } from "vitest";
import {
  deferWorkspaceDecisionSchema,
  nextDecisionRevision,
  scheduleDecisionAnswerSchema,
  scheduleDecisionUndoSchema,
} from "./workspace-decision.js";

it("rejects an offline answer after Undo even when the source and choice IDs are unchanged", () => {
  const phone = scheduleDecisionAnswerSchema.parse({ choice: "accept", expectedRevision: "1" });
  const accepted = nextDecisionRevision("1", phone.expectedRevision);
  expect(accepted).toBe("2");
  const mac = scheduleDecisionUndoSchema.parse({ expectedRevision: accepted });
  const reopened = nextDecisionRevision("2", mac.expectedRevision);
  expect(reopened).toBe("3");
  expect(nextDecisionRevision("3", phone.expectedRevision)).toBeNull();
  expect(nextDecisionRevision("3", mac.expectedRevision)).toBeNull();
  expect(nextDecisionRevision("3", "3")).toBe("4");
});

it("requires a positive, exact revision for versioned writes and preserves decimal precision", () => {
  for (const revision of [
    undefined,
    null,
    1,
    "0",
    "01",
    "-5",
    "1.1",
    "1e2",
    "1 ",
    "1".repeat(20),
  ]) {
    expect(
      scheduleDecisionAnswerSchema.safeParse({ choice: "accept", expectedRevision: revision })
        .success,
    ).toBe(false);
    expect(scheduleDecisionUndoSchema.safeParse({ expectedRevision: revision }).success).toBe(
      false,
    );
    expect(
      deferWorkspaceDecisionSchema.safeParse({
        id: crypto.randomUUID(),
        workspace: "calendar",
        date: "2026-12-18",
        revision,
      }).success,
    ).toBe(false);
  }
  expect(nextDecisionRevision("9007199254740992", "9007199254740992")).toBe("9007199254740993");
  expect(nextDecisionRevision("9".repeat(19), "9".repeat(19))).toBeNull();
});
