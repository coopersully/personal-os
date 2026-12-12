import { type FinanceActionReview, financeReviewManifestPageSchema } from "@personal-os/domain";
import type { PersonalOsApiClient } from "../client.js";

export type CompleteFinanceReview = FinanceActionReview & { manifestProof?: string };
export function needsFinanceManifest(review: FinanceActionReview) {
  return (
    review.status === "pending" &&
    review.actionKind === "maintenance_turn" &&
    (review.changes.length === 100 || review.sourceRefs.length === 100)
  );
}

export async function loadCompleteFinanceReview(
  api: Pick<PersonalOsApiClient, "getFinanceReviewManifest">,
  review: FinanceActionReview,
): Promise<CompleteFinanceReview> {
  if (!needsFinanceManifest(review)) return review;
  const changes: FinanceActionReview["changes"] = [];
  const sourceRefs: FinanceActionReview["sourceRefs"] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  let expected: { changeCount: number; sourceCount: number } | undefined;
  const invalid = () =>
    new Error("This review is incomplete. Reload the changes before approving.");
  for (;;) {
    const page = financeReviewManifestPageSchema.parse(
      await api.getFinanceReviewManifest(review.id, cursor),
    );
    expected ??= { changeCount: page.changeCount, sourceCount: page.sourceCount };
    if (
      page.reviewId !== review.id ||
      page.fingerprint !== review.fingerprint ||
      page.changeCount !== expected.changeCount ||
      page.sourceCount !== expected.sourceCount ||
      page.changeCount < review.changes.length ||
      page.sourceCount < review.sourceRefs.length ||
      page.changes.length !== Math.min(100, expected.changeCount - changes.length) ||
      page.sourceRefs.length !== Math.min(100, expected.sourceCount - sourceRefs.length)
    )
      throw invalid();
    changes.push(...page.changes);
    sourceRefs.push(...page.sourceRefs);
    if (changes.length === expected.changeCount && sourceRefs.length === expected.sourceCount) {
      if (!page.approvalProof || page.nextCursor) throw invalid();
      return { ...review, changes, sourceRefs, manifestProof: page.approvalProof };
    }
    if (!page.nextCursor || page.approvalProof || seen.has(page.nextCursor)) throw invalid();
    cursor = page.nextCursor;
    seen.add(cursor);
  }
}
export function approveCompleteFinanceReview(
  api: Pick<PersonalOsApiClient, "approveFinanceActionReview">,
  review: CompleteFinanceReview,
) {
  if (review.manifestProof) return api.approveFinanceActionReview(review.id, review.manifestProof);
  if (needsFinanceManifest(review)) throw new Error("Reload the full review before approving.");
  return api.approveFinanceActionReview(review.id);
}

export function financeEvidenceLabels(review: FinanceActionReview) {
  return review.sourceRefs.map((ref, index) =>
    [
      String(index + 1) + ".",
      ref.provider,
      ref.sourceType.replaceAll("_", " "),
      ref.remoteId,
      ref.revision,
    ]
      .filter(Boolean)
      .join(" "),
  );
}
