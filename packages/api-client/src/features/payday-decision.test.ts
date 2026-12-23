import {
  answerPaycheckQuestion,
  answerPaydayDecision,
  undoPaydayDecision,
} from "./payday-decision.js";

const card = { id: "card", revision: 0, amountCents: 5_000 };
const failure = (status?: number) => Object.assign(new Error("no"), status ? { status } : {});
const read = (values: object) =>
  vi.fn(async () => ({ decisions: [], holds: [], settled: [], ...values }) as never);

describe("paycheck question", () => {
  const paycheck = { incomeStreamId: "stream", revision: 4 };
  const stream = (status: string, revision = 5) => ({ id: "stream", status, revision });
  const ask = (update: unknown, rows: unknown[] = [], isPay = true) => {
    const updateFinanceIncomeStream =
      update instanceof Error ? vi.fn().mockRejectedValue(update) : vi.fn(async () => update);
    const api = { updateFinanceIncomeStream, listFinanceIncomeStreams: vi.fn(async () => rows) };
    return { api, answer: answerPaycheckQuestion(api as never, paycheck, isPay) };
  };

  it("confirms or sets aside exactly the deposit that was shown", async () => {
    const yes = ask(stream("active"));
    await expect(yes.answer).resolves.toBe("applied");
    expect(yes.api.updateFinanceIncomeStream).toHaveBeenCalledWith("stream", {
      expectedRevision: 4,
      status: "active",
    });
    await expect(ask(stream("paused"), [], false).answer).resolves.toBe("applied");
    await expect(ask({ status: "review", result: null }).answer).resolves.toBe("unconfirmed");
  });

  it("settles refusals and lost responses honestly", async () => {
    await expect(ask(failure(403)).answer).resolves.toBe("denied");
    await expect(ask(failure(409)).answer).resolves.toBe("stale");
    await expect(ask(failure(), [stream("active")]).answer).resolves.toBe("applied");
    await expect(ask(failure(), [stream("needs_review", 4)]).answer).resolves.toBe("unconfirmed");
    await expect(ask(failure(), [stream("paused")]).answer).resolves.toBe("stale");
    const { api } = ask(failure());
    api.listFinanceIncomeStreams.mockRejectedValue(failure());
    await expect(answerPaycheckQuestion(api as never, paycheck, true)).resolves.toBe("unconfirmed");
  });
});

describe("payday answers", () => {
  it("sends the exact card and reports a confirmed answer", async () => {
    const answerFinancePayday = vi.fn(async () => ({}) as never);
    const api = { answerFinancePayday, getFinancePayday: read({}) };
    await expect(answerPaydayDecision(api, card, "accept")).resolves.toBe("applied");
    expect(answerFinancePayday).toHaveBeenLastCalledWith({
      id: "card",
      expectedRevision: 0,
      amountCents: 5_000,
      answer: "hold",
    });
    await answerPaydayDecision(api, card, "decline");
    expect(answerFinancePayday).toHaveBeenLastCalledWith(
      expect.objectContaining({ answer: "skip" }),
    );
  });

  it.each([
    [403, "denied"],
    [409, "stale"],
  ])("maps a %s refusal to %s without reading back", async (status, outcome) => {
    const getFinancePayday = read({});
    const answerFinancePayday = vi.fn().mockRejectedValue(failure(status));
    await expect(
      answerPaydayDecision({ answerFinancePayday, getFinancePayday }, card, "accept"),
    ).resolves.toBe(outcome);
    expect(getFinancePayday).not.toHaveBeenCalled();
  });

  it("settles a lost response from a fresh read", async () => {
    const answerFinancePayday = vi.fn().mockRejectedValue(failure());
    const after = (values: object, side: "accept" | "decline" = "accept") =>
      answerPaydayDecision({ answerFinancePayday, getFinancePayday: read(values) }, card, side);
    await expect(after({ holds: [{ ...card, revision: 1 }] })).resolves.toBe("applied");
    // Another device held a newly worked out amount for the same goal.
    await expect(after({ holds: [{ ...card, revision: 1, amountCents: 6_000 }] })).resolves.toBe(
      "stale",
    );
    await expect(
      after({ settled: [{ ...card, revision: 1, status: "declined" }] }, "decline"),
    ).resolves.toBe("applied");
    await expect(after({ holds: [{ id: "card", revision: 1 }] }, "decline")).resolves.toBe("stale");
    await expect(after({ decisions: [card] })).resolves.toBe("unconfirmed");
    await expect(
      answerPaydayDecision(
        { answerFinancePayday, getFinancePayday: vi.fn().mockRejectedValue(failure()) },
        card,
        "accept",
      ),
    ).resolves.toBe("unconfirmed");
  });
});

describe("payday undo", () => {
  const choice = { id: "card", revision: 1, to: "open" as const };
  it.each([
    [409, "changed"],
    [404, "refused"],
  ])("maps a %s refusal to %s", async (status, outcome) => {
    const undoFinancePaydayAnswer = vi.fn().mockRejectedValue(failure(status));
    await expect(
      undoPaydayDecision({ undoFinancePaydayAnswer, getFinancePayday: read({}) }, choice),
    ).resolves.toBe(outcome);
  });

  it("confirms an undo, or reads it back after a lost response", async () => {
    const getFinancePayday = read({});
    await expect(
      undoPaydayDecision(
        { undoFinancePaydayAnswer: vi.fn(async () => ({}) as never), getFinancePayday },
        choice,
      ),
    ).resolves.toBe("undone");
    const undoFinancePaydayAnswer = vi.fn().mockRejectedValue(failure());
    const after = (values: object) =>
      undoPaydayDecision({ undoFinancePaydayAnswer, getFinancePayday: read(values) }, choice);
    await expect(after({ decisions: [{ id: "card", revision: 2 }] })).resolves.toBe("undone");
    await expect(after({ holds: [choice] })).resolves.toBe("failed");
    await expect(after({ settled: [{ id: "card", revision: 4 }] })).resolves.toBe("changed");
    // Marked as moved elsewhere at the revision this undo would have used.
    await expect(after({ settled: [{ id: "card", revision: 2 }] })).resolves.toBe("changed");
    const unmoved = (values: object) =>
      undoPaydayDecision(
        { undoFinancePaydayAnswer, getFinancePayday: read(values) },
        { ...choice, to: "held" },
      );
    await expect(unmoved({ holds: [{ id: "card", revision: 2 }] })).resolves.toBe("undone");
    await expect(unmoved({ decisions: [{ id: "card", revision: 2 }] })).resolves.toBe("changed");
    await expect(
      undoPaydayDecision(
        { undoFinancePaydayAnswer, getFinancePayday: vi.fn().mockRejectedValue(failure()) },
        choice,
      ),
    ).resolves.toBe("failed");
  });
});
