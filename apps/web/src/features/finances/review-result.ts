/** Successful transport can still leave an unanswered question or an unapplied change. */
export function financeReviewResult(value: unknown, intent: "answer" | "approve" | "dismiss") {
  const status = value && typeof value === "object" && "status" in value ? value.status : undefined;
  if (intent === "dismiss") {
    return status === "dismissed"
      ? { resolved: true, message: "Review dismissed." }
      : { resolved: false, message: "This review changed. Check its current status." };
  }
  if (status === "applied")
    return {
      resolved: true,
      message: intent === "answer" ? "Answer saved and applied." : "Approved and applied.",
    };
  if (status === "pending_review" && intent === "answer")
    return { resolved: true, message: "Answer saved. Approval is still required." };
  return {
    resolved: false,
    message:
      intent === "answer"
        ? "This question needs more information. Check the requested fields."
        : "Nothing was applied. Review the latest evidence before continuing.",
  };
}
