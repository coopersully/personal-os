import { repairFinanceLedger } from "../apps/api/src/finance/ledger-repair.js";
import { createDatabaseClient } from "../packages/database/src/index.js";

// Supply an explicit owner and database. Without the digest from a prior preview
// the entire page rolls back. Advance FINANCE_REPAIR_AFTER only after committing.
async function run() {
  const url = process.env.DATABASE_URL;
  const owner = process.env.FINANCE_REPAIR_OWNER;
  const after = process.env.FINANCE_REPAIR_AFTER;
  const revision = process.env.FINANCE_REPAIR_REVISION;
  if (!url || !owner) throw new Error("Missing explicit repair scope");
  const client = createDatabaseClient(url);
  try {
    const summary = await repairFinanceLedger(client.db, owner, {
      ...(after ? { after } : {}),
      ...(revision ? { revision } : {}),
    });
    process.stdout.write(
      JSON.stringify({ mode: revision ? "applied" : "preview", ...summary }) + "\n",
    );
  } finally {
    await client.close();
  }
}
run().catch(() => {
  // Driver errors can contain personal transaction data.
  process.stderr.write(
    "No repair confirmed. Check DATABASE_URL and FINANCE_REPAIR_OWNER, then preview this page again.\n",
  );
  process.exitCode = 1;
});
