import { collapseFinds } from "./mail-accounts-service.js";

const find = (
  values: Partial<Parameters<typeof collapseFinds>[0][number]> & { receivedAt: Date },
): Parameters<typeof collapseFinds>[0][number] => ({
  institutionKey: "chase",
  institution: "Chase",
  kind: "account",
  last4: "4821",
  mailAccountId: "mailbox",
  sender: "alerts@chase.com",
  remoteThreadId: "thread",
  ...values,
});

describe("collapsing Mail account finds", () => {
  it("keeps the newest email for one bank, kind and last four", () => {
    const collapsed = collapseFinds([
      find({ kind: "credit_card", remoteThreadId: "older", receivedAt: new Date("2026-10-01") }),
      find({ kind: "credit_card", remoteThreadId: "newer", receivedAt: new Date("2026-11-01") }),
      find({ kind: "checking", remoteThreadId: "oldest", receivedAt: new Date("2026-09-01") }),
    ]);
    // The last four alone cannot identify a product, so a different kind stays separate.
    expect(collapsed.map((row) => [row.kind, row.remoteThreadId])).toEqual([
      ["credit_card", "newer"],
      ["checking", "oldest"],
    ]);
  });

  it("keeps digitless finds from different threads apart and collapses the same thread", () => {
    const collapsed = collapseFinds([
      find({
        kind: "account",
        last4: null,
        remoteThreadId: "a",
        receivedAt: new Date("2026-11-05"),
      }),
      find({
        kind: "account",
        last4: null,
        remoteThreadId: "a",
        receivedAt: new Date("2026-10-05"),
      }),
      find({
        kind: "account",
        last4: null,
        remoteThreadId: "b",
        receivedAt: new Date("2026-11-03"),
      }),
      find({ kind: "savings", last4: "1100", receivedAt: new Date("2026-11-02") }),
    ]);
    expect(collapsed.map((row) => [row.kind, row.last4, row.remoteThreadId])).toEqual([
      ["account", null, "a"],
      ["account", null, "b"],
      ["savings", "1100", expect.any(String)],
    ]);
    expect(collapsed[0]?.receivedAt).toEqual(new Date("2026-11-05"));
  });
});
