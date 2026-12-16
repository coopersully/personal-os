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
  it("keeps the newest email and the most specific kind for one account", () => {
    const collapsed = collapseFinds([
      find({ kind: "credit_card", remoteThreadId: "older", receivedAt: new Date("2026-10-01") }),
      find({ kind: "account", remoteThreadId: "newer", receivedAt: new Date("2026-11-01") }),
      find({ kind: "checking", remoteThreadId: "oldest", receivedAt: new Date("2026-09-01") }),
    ]);
    // The newest generic alert keeps its email; an older statement names the kind. Once the kind
    // is known, a still older email doesn't change it.
    expect(collapsed).toEqual([
      expect.objectContaining({ kind: "credit_card", remoteThreadId: "newer", last4: "4821" }),
    ]);
  });

  it("keeps a specific newer kind and drops a digitless find once the bank has digits", () => {
    const collapsed = collapseFinds([
      find({ kind: "savings", last4: "1100", receivedAt: new Date("2026-11-02") }),
      find({ kind: "account", last4: "1100", receivedAt: new Date("2026-10-02") }),
      find({ kind: "account", last4: null, receivedAt: new Date("2026-11-05") }),
      find({
        institutionKey: "citi",
        institution: "Citi",
        last4: null,
        receivedAt: new Date("2026-11-03"),
      }),
    ]);
    expect(collapsed.map((row) => [row.institutionKey, row.kind, row.last4])).toEqual([
      ["citi", "account", null],
      ["chase", "savings", "1100"],
    ]);
  });
});
