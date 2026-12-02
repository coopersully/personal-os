import { type textingAgentRuns, textMessages } from "@personal-os/database";
import { and, eq, inArray } from "drizzle-orm";
import type { TextingAgentTransaction } from "./texting-agent-authority.js";

/** Frozen input membership determines the destination even when SMS consent changes. */
export async function runChannel(
  tx: Pick<TextingAgentTransaction, "select">,
  run: typeof textingAgentRuns.$inferSelect,
): Promise<"app" | "sms" | null> {
  if (!run.inputMessageIds.length) return "sms";
  const inputs = await tx
    .select({ source: textMessages.occurredAtSource })
    .from(textMessages)
    .where(
      and(
        eq(textMessages.userId, run.userId),
        eq(textMessages.connectionId, run.connectionId),
        eq(textMessages.direction, "inbound"),
        inArray(textMessages.id, run.inputMessageIds),
      ),
    );
  if (inputs.length !== run.inputMessageIds.length) return null;
  if (inputs.every((input) => input.source === "nohmi")) return "app";
  if (inputs.every((input) => input.source === "provider")) return "sms";
  return null;
}
