import { randomUUID } from "node:crypto";
import { claimWorkInputSchema, recordWorkResultSchema, workRefSchema } from "./work.js";

describe("native work public contracts", () => {
  const work = { domain: "tasks", kind: "question", id: randomUUID() };
  it("rejects caller authority and invalid native identities", () => {
    expect(
      claimWorkInputSchema.safeParse({
        work,
        expectedRevision: "1",
        mutationKey: randomUUID(),
        userId: randomUUID(),
      }).success,
    ).toBe(false);
    expect(workRefSchema.safeParse({ ...work, domain: "arbitrary_table" }).success).toBe(false);
    expect(workRefSchema.safeParse({ ...work, id: "not-a-native-uuid" }).success).toBe(false);
  });
  it("bounds receipt references and fences", () => {
    const input = {
      work,
      expectedRevision: "1",
      mutationKey: randomUUID(),
      claimId: randomUUID(),
      fence: 1,
      disposition: "completed",
      receiptRefs: [],
    };
    expect(recordWorkResultSchema.safeParse(input).success).toBe(true);
    expect(recordWorkResultSchema.safeParse({ ...input, fence: 0 }).success).toBe(false);
    expect(
      recordWorkResultSchema.safeParse({
        ...input,
        receiptRefs: Array.from({ length: 51 }, () => ({
          operation: "tasks.answer",
          id: randomUUID(),
        })),
      }).success,
    ).toBe(false);
  });
});
