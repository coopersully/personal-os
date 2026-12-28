import { type Database, mailThreads } from "@personal-os/database";
import { idSchema } from "@personal-os/domain";
import { splitMailConversation } from "@personal-os/domain/texting";
import { and, eq, isNull, sql } from "drizzle-orm";
import { AppError } from "../errors.js";

export function discussedThreadId(text: string) {
  const { tag } = splitMailConversation(text);
  if (tag) return tag.id;
  const decision =
    /^(?:Mail decision|Decision): [^\n]+ \[mail-decision:([0-9a-f-]{36})@\d+\](?:\n\n|$)/i.exec(
      text,
    );
  const id = idSchema.safeParse(decision?.[1]);
  return id.success ? id.data : null;
}
export async function recordMailDiscussion(
  tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
  userId: string,
  text: string,
) {
  const id = discussedThreadId(text);
  if (!id) return;
  const [thread] = await tx
    .update(mailThreads)
    .set({ agentDiscussedAt: sql`now()` })
    .where(
      and(eq(mailThreads.userId, userId), eq(mailThreads.id, id), isNull(mailThreads.deletedAt)),
    )
    .returning({ id: mailThreads.id });
  if (!thread) throw new AppError("not_found", "The attached conversation is unavailable.");
}
