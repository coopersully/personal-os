import type { Database } from "@personal-os/database";
import { createFinanceLedgerService } from "./ledger-service.js";

export async function reviewedLegs(db: Database, userId: string, transactionIds: string[]) {
  const service = createFinanceLedgerService({ db, now: () => new Date() });
  return Promise.all(
    transactionIds.map(async (transactionId) => {
      const { data } = await service.getTransaction(userId, transactionId);
      if (!data.editRevision) throw new Error("Missing edit revision");
      return {
        transactionId,
        expectedEditRevision: data.editRevision,
        expectedTransactionUpdatedAt: data.updatedAt,
      };
    }),
  );
}
