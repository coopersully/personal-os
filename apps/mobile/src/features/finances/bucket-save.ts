import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import type { FinanceBudgetBucket, FinanceBudgetBucketTaxonomy } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { type WriteFailure, writeFailure } from "./budget-write";
import { appliedTransaction } from "./mutations";

type Api = Pick<PersonalOsApiClient, "createFinanceBudgetBucket" | "updateFinanceBudgetBucket">;

/** The bucket a create just made, from the taxonomy the server answered with. */
export function newBucket(
  result: Parameters<typeof appliedTransaction<FinanceBudgetBucketTaxonomy>>[0],
  name: string,
) {
  return appliedTransaction(result)?.buckets.find((bucket) => bucket.name === name) ?? null;
}

/** A new bucket is made first and filled second. It stays if filling it fails. */
export async function fillBucket(
  api: Api,
  bucket: FinanceBudgetBucket,
  categoryIds: readonly string[],
) {
  if (!categoryIds.length) return true;
  try {
    const result = await api.updateFinanceBudgetBucket(bucket.id, {
      categoryIds: [...categoryIds],
      expectedVersion: bucket.version,
      idempotencyKey: randomUUID(),
    });
    return !!appliedTransaction(result);
  } catch {
    return false;
  }
}

export const bucketNameTaken = (error: unknown) =>
  writeFailure(error) === "conflict" &&
  error instanceof ApiClientError &&
  error.message.includes("already exists");
const taken = "A bucket with that name already exists. Choose another name.";
const failures: Record<WriteFailure, string> = {
  conflict: "Your buckets changed elsewhere. Your draft is still here; try again.",
  failed_before: "That save failed and nothing was saved. Your draft is still here; try again.",
  in_progress: "This save is still in progress. Wait a moment, then try again.",
  rejected: "Couldn’t save this bucket. Your draft is still here.",
  unknown:
    "Couldn’t confirm the save. Your draft is still here; saving again won’t apply it twice.",
};

export type NewBucketResult =
  | { outcome: "added"; bucket: FinanceBudgetBucket; filled: boolean }
  | { outcome: "submitted"; message: string }
  /** `settled` failures wrote nothing, so the next try is a new request. */
  | { outcome: "failed"; settled: boolean; message: string };

export async function saveNewBucket(
  api: Api,
  input: {
    name: string;
    description: string | null;
    categoryIds: readonly string[];
    idempotencyKey: string;
  },
): Promise<NewBucketResult> {
  const { categoryIds, ...fields } = input;
  try {
    const result = await api.createFinanceBudgetBucket(fields);
    const bucket = newBucket(result, input.name);
    if (bucket)
      return { outcome: "added", bucket, filled: await fillBucket(api, bucket, categoryIds) };
    return {
      outcome: "submitted",
      message:
        "status" in result && result.status === "needs_input"
          ? "More information is needed. The bucket has not changed."
          : "Submitted for approval. The bucket has not changed.",
    };
  } catch (error) {
    const failure = writeFailure(error);
    return {
      outcome: "failed",
      settled: failure !== "unknown" && failure !== "in_progress",
      message: bucketNameTaken(error) ? taken : failures[failure],
    };
  }
}
