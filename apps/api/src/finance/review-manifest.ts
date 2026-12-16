import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type {
  financeAgentActionReviews,
  financeMaintenanceCandidateItems,
} from "@personal-os/database";
import {
  type FinanceReviewManifestPage,
  financeActionReviewSchema,
  financeReviewManifestPageSchema,
} from "@personal-os/domain";
import { AppError } from "../errors.js";
import { stableFinanceActionInput } from "../finance-action-identity.js";
import type { Principal } from "../types.js";

type Review = typeof financeAgentActionReviews.$inferSelect;
type Item = Pick<
  typeof financeMaintenanceCandidateItems.$inferSelect,
  "safeChanges" | "sourceRefs" | "fingerprint" | "ordinal"
>;
const pageSize = 100;
const lifetime = 30 * 60_000;
const stale = () =>
  new AppError("conflict", "The review changed or expired. Reload all changes before approving.");

export function reviewManifestDigest(items: readonly Item[]) {
  return createHash("sha256")
    .update(
      stableFinanceActionInput(
        items.map(({ ordinal, fingerprint, safeChanges, sourceRefs }) => [
          ordinal,
          fingerprint,
          safeChanges,
          sourceRefs,
        ]),
      ),
    )
    .digest("hex");
}

/** A signed continuation proves that each preceding page was served to this principal.
 * It never replaces the settlement transaction's live authorization or evidence checks. */
export function reviewManifest(
  review: Review,
  items: readonly Item[],
  principal: Principal,
  key: string,
  now: Date,
  direct = false,
) {
  const digest = reviewManifestDigest(items);
  const { manifestDigest, itemFingerprints } = review.privatePayload;
  if (
    review.userId !== principal.userId ||
    (review.actionKind === "maintenance_turn") === direct ||
    review.status !== "pending" ||
    !items.length ||
    (manifestDigest !== undefined && manifestDigest !== digest) ||
    !Array.isArray(itemFingerprints) ||
    itemFingerprints.length !== items.length ||
    items.some(
      (item, index) => item.fingerprint !== itemFingerprints[index] || !item.safeChanges.length,
    )
  )
    throw stale();
  const changes = items.flatMap((item) =>
    financeActionReviewSchema.shape.changes.element.array().min(1).parse(item.safeChanges),
  );
  const refs = items.flatMap((item) =>
    financeActionReviewSchema.shape.sourceRefs.element.array().parse(item.sourceRefs),
  );
  if (
    stableFinanceActionInput(review.safeChanges) !==
      stableFinanceActionInput(changes.slice(0, pageSize)) ||
    stableFinanceActionInput(review.sourceRefs) !==
      stableFinanceActionInput(refs.slice(0, pageSize))
  )
    throw stale();
  const length = Math.max(changes.length, refs.length);
  const binding = JSON.stringify([
    "finance-review-v1",
    review.userId,
    principal.actorType,
    principal.actorId,
    principal.authorizationConnectionId,
    principal.sessionId,
    [...principal.scopes].sort(),
    review.id,
    review.expectedRevision,
    review.fingerprint,
    digest,
    length,
  ]);
  const sign = (kind: "page" | "complete", offset: number, expires: number) => {
    const data = kind + "." + offset + "." + expires;
    return data + "." + createHmac("sha256", key).update(binding).update(data).digest("base64url");
  };
  function verify(token: string, kind: "page" | "complete") {
    const [, index, deadline] = token.split(".");
    const offset = Number(index),
      expires = Number(deadline);
    const expected = Buffer.from(sign(kind, offset, expires));
    const actual = Buffer.from(token);
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(expires) ||
      expires <= now.getTime() ||
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    )
      throw stale();
    return { offset, expires };
  }
  return {
    page(cursor?: string): FinanceReviewManifestPage {
      const { offset, expires } =
        cursor === undefined
          ? { offset: 0, expires: now.getTime() + lifetime }
          : verify(cursor, "page");
      const end = offset + pageSize;
      return financeReviewManifestPageSchema.parse({
        reviewId: review.id,
        fingerprint: review.fingerprint,
        changeCount: changes.length,
        sourceCount: refs.length,
        changes: changes.slice(offset, end),
        sourceRefs: refs.slice(offset, end),
        nextCursor: end < length ? sign("page", end, expires) : null,
        approvalProof: end >= length ? sign("complete", length, expires) : null,
      });
    },
    requireComplete(proof: string | undefined) {
      if (length > pageSize && (!proof || verify(proof, "complete").offset !== length))
        throw stale();
    },
  };
}

/** Direct reviews retain the entire proposal in one locked row. Only the list
 * projection is bounded. Bind long proposals to the same page proof as a turn. */
export function directReviewManifest(review: Review, principal: Principal, key: string, now: Date) {
  const item = {
    ordinal: 0,
    fingerprint: review.fingerprint,
    safeChanges: review.safeChanges,
    sourceRefs: review.sourceRefs,
  };
  return reviewManifest(
    {
      ...review,
      safeChanges: item.safeChanges.slice(0, pageSize),
      sourceRefs: item.sourceRefs.slice(0, pageSize),
      privatePayload: { itemFingerprints: [review.fingerprint] },
    },
    [item],
    principal,
    key,
    now,
    true,
  );
}
