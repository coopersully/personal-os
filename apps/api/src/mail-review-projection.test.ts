import type { mailStewardshipQuestions, workspaceMaintenanceRuns } from "@personal-os/database";
import { projectMailWork } from "./mail-review-projection.js";

type Question = typeof mailStewardshipQuestions.$inferSelect;
type Run = typeof workspaceMaintenanceRuns.$inferSelect;
const at = new Date("2026-12-23T12:00:00Z");
const question = (id: string, kind: Question["kind"] = "needs_disposition") =>
  ({
    accountId: "account",
    createdAt: at,
    id,
    kind,
    options: [{ label: "Keep active", value: "active" }],
    reason: `Reason ${kind}.`,
    status: "open",
    threadId: `thread-${id}`,
    updatedAt: at,
  }) as unknown as Question;
const run = (status: string) =>
  ({ id: "run", lastSafeError: null, status, updatedAt: at }) as unknown as Run;
const project = (mailQuestions: Question[], status = "completed_with_questions") =>
  projectMailWork({
    includePreview: true,
    stackMailQuestions: true,
    results: { mailQuestions, mailRuns: [run(status)] },
  });

describe("Mail questions in the review list", () => {
  it("shows 34 imported conversations as one item, not 34 and a run", () => {
    const items = project(Array.from({ length: 34 }, (_, index) => question(`q${index}`)));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      action: { to: "/mail?view=questions" },
      id: "mail-questions:open",
      title: "Sort 34 Mail conversations",
    });
  });

  it("keeps the last one in the same item, and asks every other kind on its own", () => {
    // The id must not change as the stack empties, or the open stack closes on its last card.
    expect(project([question("only")])).toMatchObject([
      {
        action: { label: "Sort conversation" },
        id: "mail-questions:open",
        title: "Sort 1 Mail conversation",
      },
    ]);
    expect(
      project([question("a"), question("b"), question("owner", "needs_owner")]).map(
        (item) => item.id,
      ),
    ).toEqual(["mail-run:run", "mail-questions:open", "mail-question:owner"]);
  });

  it("keeps one item per question for an app that can't open the stack", () => {
    const items = projectMailWork({
      includePreview: true,
      results: { mailQuestions: [question("a"), question("b")], mailRuns: [] },
    });
    expect(items.map((item) => item.id)).toEqual(["mail-question:a", "mail-question:b"]);
  });

  it("asks a filing question without choices on its own, where it takes a typed answer", () => {
    const typed = { ...question("typed"), options: [] } as Question;
    expect(project([question("a"), typed], "completed").map((item) => item.id)).toEqual([
      "mail-questions:open",
      "mail-question:typed",
    ]);
  });

  it("still reports a blocked run beside the stack, and names a shared reason once", () => {
    const items = project([question("a"), question("b")], "blocked");
    expect(items.map((item) => item.id)).toEqual(["mail-run:run", "mail-questions:open"]);
    expect(JSON.stringify(items[0]?.preview).match(/Reason needs_disposition/g)).toHaveLength(1);
  });
});
