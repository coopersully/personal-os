import { createHmac } from "node:crypto";
import { knowledgeForgetSuppressions } from "@personal-os/database";
import { and, eq, ne } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { KnowledgeTransaction } from "./access.js";

function fingerprint(key: Uint8Array, purpose: string, userId: string, claimKey?: string) {
  return createHmac("sha256", key)
    .update(JSON.stringify(["knowledge-forgetting-v1", purpose, userId, claimKey ?? null]))
    .digest("hex");
}

export function knowledgeForgetKeyProof(key: Uint8Array, userId: string) {
  return fingerprint(key, "key-proof", userId);
}

export function knowledgeForgetFingerprint(key: Uint8Array, userId: string, claimKey: string) {
  return fingerprint(key, "claim", userId, claimKey);
}

export function validKnowledgeForgetKey(key: Uint8Array | undefined): key is Uint8Array {
  return key !== undefined && key.byteLength >= 32;
}

export async function assertKnowledgeForgetKey(
  tx: KnowledgeTransaction,
  userId: string,
  key: Uint8Array | undefined,
) {
  const [mismatch] = await tx
    .select({ fingerprint: knowledgeForgetSuppressions.fingerprint })
    .from(knowledgeForgetSuppressions)
    .where(
      and(
        eq(knowledgeForgetSuppressions.userId, userId),
        validKnowledgeForgetKey(key)
          ? ne(knowledgeForgetSuppressions.keyProof, knowledgeForgetKeyProof(key, userId))
          : undefined,
      ),
    )
    .limit(1);
  if (mismatch)
    throw new AppError("service_unavailable", "Knowledge suppression is temporarily unavailable.");
}

export async function hasKnowledgeForgetSuppression(
  tx: KnowledgeTransaction,
  userId: string,
  key: Uint8Array | undefined,
  claimKey: string | null,
) {
  await assertKnowledgeForgetKey(tx, userId, key);
  if (!claimKey || !validKnowledgeForgetKey(key)) return false;
  const [row] = await tx
    .select({ fingerprint: knowledgeForgetSuppressions.fingerprint })
    .from(knowledgeForgetSuppressions)
    .where(
      and(
        eq(knowledgeForgetSuppressions.userId, userId),
        eq(
          knowledgeForgetSuppressions.fingerprint,
          knowledgeForgetFingerprint(key, userId, claimKey),
        ),
      ),
    );
  return row !== undefined;
}

export async function admitKnowledgeClaim(
  tx: KnowledgeTransaction,
  {
    userId,
    claimKey,
    key,
    explicitReadd,
  }: {
    userId: string;
    claimKey: string | null;
    key: Uint8Array | undefined;
    explicitReadd: boolean;
  },
) {
  if (!(await hasKnowledgeForgetSuppression(tx, userId, key, claimKey))) return;
  if (!explicitReadd || !claimKey || !validKnowledgeForgetKey(key))
    throw new AppError(
      "conflict",
      "Only the account owner can explicitly re-add forgotten knowledge.",
    );
  await tx
    .delete(knowledgeForgetSuppressions)
    .where(
      and(
        eq(knowledgeForgetSuppressions.userId, userId),
        eq(
          knowledgeForgetSuppressions.fingerprint,
          knowledgeForgetFingerprint(key, userId, claimKey),
        ),
      ),
    );
}
