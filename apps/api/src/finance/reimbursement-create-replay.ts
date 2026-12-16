import { auditEvents, type Database, type financeReimbursements } from "@personal-os/database";
import { type ReconcileFinanceReimbursementInput, toCents } from "@personal-os/domain";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { financeActionFingerprint } from "../finance-action-identity.js";

type Request = Extract<ReconcileFinanceReimbursementInput, { operation: "create" }>;
type Claim = typeof financeReimbursements.$inferSelect;

export function createClaimFingerprint(input: Request) {
  return financeActionFingerprint("reimbursement:create", {
    allocationId: input.allocationId,
    expectedCents: toCents(input.expectedAmount),
    payer: input.payer,
    dueDate: input.dueDate,
    rationale: input.rationale,
    evidence: input.evidence,
  });
}

// Editing replaces the claim's amount, rationale and evidence in place. Identify
// a retried create by its original input, but return the current claim. The
// immutable before-image covers claims created before fingerprints were stored.
export async function findClaimReplay(
  tx: Pick<Database, "select">,
  userId: string,
  claims: Claim[],
  input: Request,
) {
  if (!claims.length) return undefined;
  const fingerprint = createClaimFingerprint(input);
  const matches = claims.filter(
    (row) =>
      createClaimFingerprint({
        operation: "create",
        allocationId: row.allocationId,
        expectedAmount: row.expectedAmount / 100,
        payer: row.payer,
        dueDate: row.dueDate,
        rationale: row.rationale,
        evidence: row.evidence as Request["evidence"],
      }) === fingerprint,
  );
  const history = claims.filter((row) => row.revision > 1);
  if (!history.length) return matches[0];
  const a = auditEvents;
  const prior = sql`(${a.before}->'reimbursement')`;
  const rows = await tx
    .select({ id: a.entityId })
    .from(a)
    .where(
      and(
        eq(a.userId, userId),
        eq(a.entityType, "finance_reimbursement"),
        inArray(
          a.entityId,
          history.map((row) => row.id),
        ),
        or(
          and(
            eq(a.action, "finance.reimbursement_created"),
            sql`${a.after}->>'createFingerprint' = ${fingerprint}`,
          ),
          and(
            eq(a.action, "finance.reimbursement_corrected"),
            sql`${prior} @> ${JSON.stringify({ allocationId: input.allocationId, expectedAmount: input.expectedAmount, payer: input.payer, dueDate: input.dueDate, rationale: input.rationale })}::jsonb`,
            sql`${prior}->'evidence' = ${JSON.stringify(input.evidence)}::jsonb`,
          ),
        ),
      ),
    );
  const ids = new Set([...matches.map((row) => row.id), ...rows.map((row) => row.id)]);
  if (ids.size > 1)
    throw new AppError(
      "conflict",
      "More than one reimbursement matches this request. Review the existing claims.",
    );
  return claims.find((row) => ids.has(row.id));
}
