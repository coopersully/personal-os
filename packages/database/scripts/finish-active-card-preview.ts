import { finishActiveCardPreview } from "../src/active-card-preview.js";
import { createDatabaseClient } from "../src/client.js";

const url = process.env.ACTIVE_CARD_PREVIEW_DATABASE_URL;
if (!url) throw new Error("Set ACTIVE_CARD_PREVIEW_DATABASE_URL to an isolated preview copy.");
const database = createDatabaseClient(url);
try {
  await finishActiveCardPreview(database.db);
} finally {
  await database.close();
}
