import { createHash, randomUUID } from "node:crypto";
import { renderMailMime } from "@personal-os/connectors";
import type { Pool } from "pg";
import { expect } from "vitest";
import {
  cancelMailDelivery,
  type MailDeliveryCurrent,
  type MailDeliveryPort,
  type MailDeliveryRecord,
  pickupMailDelivery,
  prepareMailDeliveryFiles,
  settleMailDelivery,
} from "./delivery-confirmation.js";
import {
  confirmReplyEnvelope,
  prepareReplyEnvelope,
  type ReplyApprovalPort,
  type ReplyApprovalRecord,
  type ReplyEnvelopeInput,
} from "./reply-envelope.js";

export type InvoiceParentEvidence = {
  accountId: string;
  address: string;
  remoteThreadId: string;
  rfcMessageId: string;
  references: string[];
  providerRevision: string;
  from: string;
  to: string[];
  cc: string[];
  replyTo: string[];
  sendingSupported: boolean;
};
/** Disposable fixture ports, not installed application storage or verified provider authority. */
export async function invoiceDeliveryJourney(
  pool: Pool,
  selected: {
    ownerId: string;
    accountId: string;
    address: string;
    threadId: string;
    messageId: string;
    bytes: Buffer;
    readParent(): Promise<InvoiceParentEvidence>;
    changeParent(kind: "account" | "rfc" | "thread" | "restore"): Promise<void>;
  },
) {
  const a = await pool.connect(),
    b = await pool.connect();
  const table = `invoice_journey_${randomUUID().replaceAll("-", "")}`;
  let now = 100;
  try {
    const pidA = (await a.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const pidB = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    expect(pidA).not.toBe(pidB);
    await a.query(
      `CREATE TABLE ${table} (kind text, id text, record jsonb, current jsonb, PRIMARY KEY(kind,id))`,
    );
    const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
    const descriptor = (bytes: Buffer, revision: string) => ({
      id: "invoice",
      ownerId: selected.ownerId,
      objectRevision: revision,
      size: bytes.length,
      contentHash: digest(bytes),
      filename: "invoice.pdf",
      contentType: "application/pdf",
      uploadComplete: true,
    });
    const parentEvidence = await selected.readParent();
    const parentRevision = (value: InvoiceParentEvidence) =>
      digest(Buffer.from(JSON.stringify(value)));
    const transport = (value: InvoiceParentEvidence) => ({
      providerRevision: value.providerRevision,
      rfcMessageId: value.rfcMessageId,
      references: [...value.references],
      remoteThreadId: value.remoteThreadId,
    });
    const current: ReplyEnvelopeInput = {
      id: randomUUID(),
      mode: "reply",
      expectedParentRevision: parentRevision(parentEvidence),
      parent: {
        ownerId: selected.ownerId,
        accountId: selected.accountId,
        messageId: selected.messageId,
        threadId: selected.threadId,
        revision: parentRevision(parentEvidence),
        from: parentEvidence.from,
        to: parentEvidence.to,
        cc: parentEvidence.cc,
        // Stored Reply-To is used only as explicitly simulated trusted scoped evidence.
        replyTo: { state: "verified", addresses: parentEvidence.replyTo },
      },
      own: {
        ownerId: selected.ownerId,
        revision: "own1",
        addresses: [selected.address],
        state: "verified",
      },
      identity: {
        state: "verified",
        ownerId: selected.ownerId,
        accountId: selected.accountId,
        aliasId: "selected-alias",
        aliasRevision: "alias1",
        address: selected.address,
        authorityRevision: "grant1",
        sendingSupported: parentEvidence.sendingSupported,
      },
      draft: {
        ownerId: selected.ownerId,
        accountId: selected.accountId,
        draftId: "single-editable-draft",
        revision: "d1",
        aliasId: "selected-alias",
        aliasRevision: "alias1",
        parent: {
          messageId: selected.messageId,
          threadId: selected.threadId,
          transport: transport(parentEvidence),
        },
        to: [],
        cc: [],
        bcc: ["private@example.test"],
        subject: "Corrected invoice",
        bodyText: "Please use this invoice",
        bodyHtml: null,
        files: [descriptor(selected.bytes, "original")],
      },
      edited: { to: parentEvidence.replyTo, cc: parentEvidence.cc, bcc: ["private@example.test"] },
      now,
      timing: {
        kind: "scheduled",
        date: "1970-01-01",
        time: "00:01",
        timeZone: "UTC",
        lateToleranceMs: 5000,
      },
      expiresAt: 65000,
    };
    async function transaction<R, C, T>(
      client: typeof a,
      kind: string,
      id: string,
      operation: (record: R | null, current: C | null) => { record: R | null; result: T },
    ) {
      await client.query("BEGIN");
      try {
        const row = (
          await client.query(
            `SELECT record,current FROM ${table} WHERE kind=$1 AND id=$2 FOR UPDATE`,
            [kind, id],
          )
        ).rows[0];
        const fresh = row ? { ...row.current, now } : null;
        if (fresh) {
          const evidence = await selected.readParent();
          fresh.draft = {
            ...fresh.draft,
            accountId: evidence.accountId,
            parent: { ...fresh.draft.parent, transport: transport(evidence) },
          };
        }
        if (fresh && kind === "approval") {
          const evidence = await selected.readParent();
          fresh.parent = {
            ...fresh.parent,
            accountId: evidence.accountId,
            revision: parentRevision(evidence),
          };
        }
        const next = operation(row?.record ?? null, fresh);
        if (next.record)
          await client.query(`UPDATE ${table} SET record=$3 WHERE kind=$1 AND id=$2`, [
            kind,
            id,
            JSON.stringify(next.record),
          ]);
        if (kind === "approval" && row && !(row.record as ReplyApprovalRecord).consumed) {
          const approved = next.record as ReplyApprovalRecord | null;
          if (approved?.confirmation) {
            const input = fresh as ReplyEnvelopeInput,
              snapshot = approved.confirmation.snapshot;
            const delivery: MailDeliveryRecord = {
              state: "confirmed",
              confirmation: approved.confirmation,
            };
            const deliveryCurrent: MailDeliveryCurrent = {
              now,
              draft: { ...input.draft, to: snapshot.to, cc: snapshot.cc, bcc: snapshot.bcc },
              identity: input.identity,
              parentAccessible: true,
            };
            await client.query(`INSERT INTO ${table} VALUES ('delivery',$1,$2,$3)`, [
              approved.confirmation.id,
              JSON.stringify(delivery),
              JSON.stringify(deliveryCurrent),
            ]);
          }
        }
        await client.query("COMMIT");
        return next.result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
    const approval: ReplyApprovalPort = {
      consume: (owner, id, operation) => {
        expect(owner).toBe(selected.ownerId);
        return transaction<
          ReplyApprovalRecord,
          ReplyEnvelopeInput,
          ReturnType<typeof operation>["result"]
        >(a, "approval", id, operation);
      },
    };
    const delivery = (client: typeof a): MailDeliveryPort => ({
      transact: (owner, id, operation) => {
        expect(owner).toBe(selected.ownerId);
        return transaction<
          MailDeliveryRecord,
          MailDeliveryCurrent,
          ReturnType<typeof operation>["result"]
        >(client, "delivery", id, operation);
      },
    });
    async function issue() {
      const review = prepareReplyEnvelope(current);
      if (review.state !== "review") throw new Error("Missing review");
      const claimId = randomUUID();
      await a.query(`INSERT INTO ${table} VALUES ('approval',$1,$2,$3)`, [
        claimId,
        JSON.stringify({
          claimId,
          ownerId: selected.ownerId,
          sessionId: "human",
          reviewHash: review.reviewHash,
          consumed: false,
        }),
        JSON.stringify(current),
      ]);
      return claimId;
    }
    const approve = (claimId: string) =>
      confirmReplyEnvelope(approval, {
        claimId,
        principal: { kind: "human_session", ownerId: selected.ownerId, sessionId: "human" },
      });
    for (const drift of ["account", "rfc"] as const) {
      const pending = await issue();
      await selected.changeParent(drift);
      expect(await approve(pending)).toEqual({ state: "held", reason: "stale_review" });
      await selected.changeParent("restore");
    }
    const stale = await issue();
    const corrected = Buffer.concat([selected.bytes, Buffer.from("\ncorrected")]);
    current.draft = {
      ...current.draft,
      revision: "d2",
      files: [descriptor(corrected, "corrected")],
    };
    await a.query(`UPDATE ${table} SET current=$2 WHERE kind='approval' AND id=$1`, [
      stale,
      JSON.stringify(current),
    ]);
    expect(await approve(stale)).toEqual({ state: "held", reason: "stale_review" });
    const claim = await issue();
    expect((await approve(claim)).state).toBe("confirmed");
    const cancelled = await cancelMailDelivery(delivery(b), selected.ownerId, current.id);
    expect(cancelled.state).toBe("cancelled");
    expect(
      (await a.query(`SELECT record FROM ${table} WHERE kind='delivery' AND id=$1`, [current.id]))
        .rows[0].record.editableDraft.draftId,
    ).toBe("single-editable-draft");
    expect(await cancelMailDelivery(delivery(b), selected.ownerId, current.id)).toEqual({
      state: "unavailable",
    });
    expect(
      await pickupMailDelivery(delivery(a), {
        ownerId: selected.ownerId,
        confirmationId: current.id,
        claimId: "cancelled",
      }),
    ).toEqual({ state: "unavailable" });
    current.id = randomUUID();
    current.draft = { ...current.draft, revision: "d3" };
    current.timing = {
      ...current.timing,
      kind: "scheduled",
      date: "1970-01-01",
      time: "00:02",
      timeZone: "UTC",
      lateToleranceMs: 5000,
    };
    current.expiresAt = 125000;
    expect((await approve(await issue())).state).toBe("confirmed");
    for (const drift of ["rfc", "thread"] as const) {
      await selected.changeParent(drift);
      now = 120000;
      expect(
        await pickupMailDelivery(delivery(a), {
          ownerId: selected.ownerId,
          confirmationId: current.id,
          claimId: "must-not-submit",
        }),
      ).toEqual({ state: "held", reason: "stale" });
      await selected.changeParent("restore");
      now = 100;
      current.id = randomUUID();
      current.draft = { ...current.draft, revision: `${current.draft.revision}-fresh` };
      expect((await approve(await issue())).state).toBe("confirmed");
    }
    now = 120000;
    const picked = await pickupMailDelivery(delivery(a), {
      ownerId: selected.ownerId,
      confirmationId: current.id,
      claimId: "exact-pickup",
    });
    if (picked.state !== "submitted") throw new Error("Missing scheduled pickup");
    expect(
      await prepareMailDeliveryFiles(picked, async () => ({
        objectRevision: "corrected",
        bytes: selected.bytes,
      })),
    ).toEqual({ state: "blocked", reason: "changed_file" });
    const prepared = await prepareMailDeliveryFiles(picked, async () => ({
      objectRevision: "corrected",
      bytes: corrected,
    }));
    if (prepared.state !== "ready") throw new Error("Missing corrected bytes");
    const envelope = prepared.envelope;
    const confirmedParent = envelope.parent?.transport;
    if (!confirmedParent) throw new Error("Missing confirmed transport parent");
    expect(Object.isFrozen(confirmedParent.references)).toBe(true);
    const mime = await renderMailMime(
      {
        from: envelope.identity.address,
        to: envelope.to.map((address) => ({ address, name: null })),
        cc: envelope.cc.map((address) => ({ address, name: null })),
        bcc: envelope.bcc.map((address) => ({ address, name: null })),
        threadId: confirmedParent.remoteThreadId,
        inReplyTo: confirmedParent.rfcMessageId,
        references: [...confirmedParent.references, confirmedParent.rfcMessageId],
        subject: envelope.subject,
        body: envelope.bodyText,
        files: [...envelope.files],
      },
      { html: true, attachments: true, bccEnvelope: true, maxBytes: 100000 },
    );
    expect(mime.raw.toString()).toContain(corrected.toString("base64"));
    expect(mime.raw.toString()).toContain("application/pdf");
    expect(mime.raw.toString()).toContain(`In-Reply-To: ${parentEvidence.rfcMessageId}`);
    expect(mime.raw.toString()).toContain(parentEvidence.references[0] ?? "missing-reference");
    expect(mime.raw.toString()).toContain("invoice.pdf");
    expect(mime.raw.toString()).not.toMatch(/^bcc:/im);
    expect(mime.raw.toString()).not.toContain("private@example.test");
    expect(mime.envelope.from).toBe(selected.address);
    expect(mime.envelope.to).toEqual([
      ...parentEvidence.replyTo,
      ...parentEvidence.cc,
      "private@example.test",
    ]);
    expect(envelope.accountId).toBe(selected.accountId);
    expect(envelope.parent?.messageId).toBe(selected.messageId);
    expect(
      await settleMailDelivery(delivery(b), {
        ownerId: selected.ownerId,
        confirmationId: current.id,
        claimId: "exact-pickup",
        receipt: { state: "accepted", providerReceipt: "simulated-only" },
      }),
    ).toBe(true);
    expect(
      await pickupMailDelivery(delivery(a), {
        ownerId: selected.ownerId,
        confirmationId: current.id,
        claimId: "second",
      }),
    ).toEqual({ state: "unavailable" });
    expect(
      (
        await a.query(
          `SELECT count(*) FROM ${table} WHERE kind='delivery' AND record->>'state'='accepted'`,
        )
      ).rows[0].count,
    ).toBe("1");
  } finally {
    await a.query(`DROP TABLE IF EXISTS ${table}`);
    a.release();
    b.release();
  }
}
