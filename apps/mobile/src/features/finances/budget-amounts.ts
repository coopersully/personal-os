import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { FinanceBudgetAllocation, FinanceBudgetVersion } from "@personal-os/domain";

type Plan = Pick<FinanceBudgetVersion, "allocations">;
type Line = FinanceBudgetAllocation;
const cents = (amount: number) => Math.round(amount * 100);
const sum = (lines: readonly Line[]) =>
  lines.reduce((total, line) => total + cents(line.amount), 0);
const isFor = (ids: ReadonlySet<string>) => (line: Line) =>
  line.kind === "spending" && !!line.categoryId && ids.has(line.categoryId);

/** What the plan already gives these categories, and the most it could give them, in cents. */
export function bucketRoom(plan: Plan, categoryIds: Iterable<string>) {
  const planned = sum(plan.allocations.filter(isFor(new Set(categoryIds))));
  return {
    planned,
    // Money without a job is all a bucket can grow by; the rest is spoken for.
    most: planned + sum(plan.allocations.filter((line) => line.kind === "buffer")),
  };
}

/**
 * The plan's lines with `amountCents` for these categories. Each keeps its part of the bucket, and
 * the difference comes from or goes to the cushion, so every dollar still has one job.
 */
export function withBucketAmount(
  plan: Plan,
  categories: readonly { id: string; name: string }[],
  amountCents: number,
): Line[] | null {
  const mine = isFor(new Set(categories.map(({ id }) => id)));
  const { planned, most } = bucketRoom(
    plan,
    categories.map(({ id }) => id),
  );
  const [first] = categories;
  if (!first || amountCents < 0 || amountCents > most) return null;
  let left = amountCents;
  const own = plan.allocations.filter(mine);
  const lines: Line[] = own.length
    ? own.map((line, index) => {
        const part =
          index === own.length - 1
            ? left
            : Math.round((amountCents * cents(line.amount)) / (planned || 1));
        left -= part;
        return { ...line, amount: part / 100 };
      })
    : [{ kind: "spending", key: first.name, categoryId: first.id, amount: amountCents / 100 }];
  const rest = plan.allocations.filter((line) => !mine(line) && line.kind !== "buffer");
  const cushion = plan.allocations.find((line) => line.kind === "buffer");
  const spare = most - amountCents;
  return [
    ...rest,
    ...lines.filter((line) => line.amount > 0),
    ...(spare > 0
      ? [{ key: "Cushion", ...cushion, kind: "buffer" as const, amount: spare / 100 }]
      : []),
  ];
}

/**
 * Approves a budget version the person just asked for. False means it is still a proposal, because
 * something about it has to be settled first.
 */
export async function approveBudget(
  api: Pick<PersonalOsApiClient, "getFinanceBudget" | "approveFinanceBudget">,
  saved: Pick<FinanceBudgetVersion, "id" | "planId">,
  idempotencyKey: string,
) {
  const { data: plan, approvalReadiness } = await api.getFinanceBudget(saved.planId);
  if (plan?.id !== saved.id) return false;
  if (plan.status === "active") return true;
  if (!approvalReadiness?.ready) return false;
  const result = await api.approveFinanceBudget({
    budgetVersionId: plan.id,
    expectedVersion: plan.version,
    expectedProfileVersionId: plan.profileVersionId ?? null,
    approvalSource: "user_instruction",
    idempotencyKey,
  });
  return result.data?.id === plan.id && result.data.status === "active";
}
