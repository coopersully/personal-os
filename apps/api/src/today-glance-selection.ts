import {
  type CoordinatorRanking,
  coordinatorRankingSchema,
  orderTodayGlanceItems,
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  type TodayGlanceItem,
} from "@personal-os/domain";

/** Select before consulting the coordinator. The complete order remains available for
 * decisions and checklist exclusion even when ordering suggestions are unavailable. */
export function selectToday(items: readonly TodayGlanceItem[], assisted: boolean) {
  const unique = new Map(items.map((item) => [item.id, item]));
  const ordered = orderTodayGlanceItems([...unique.values()]);
  const tied = (a: TodayGlanceItem, b: TodayGlanceItem) => {
    // Past due dates are no longer closing windows. Preserve existing coordinator
    // support for two overdue tasks when neither has an evidenced recovery cutoff.
    return a.urgency === b.urgency && (a.urgency === "overdue" || a.at === b.at);
  };
  const preview = ordered.slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT);

  function applyRanking(ranking: Pick<CoordinatorRanking, "rows"> | null) {
    const parsed = coordinatorRankingSchema.shape.rows.safeParse(ranking?.rows);
    if (!parsed.success || parsed.data.length !== preview.length) return preview;
    const ranked: TodayGlanceItem[] = [];
    for (const [index, row] of parsed.data.entries()) {
      const item = unique.get(row.id);
      const existing = preview[index];
      if (!item || !existing || !preview.includes(item) || !tied(item, existing)) return preview;
      ranked.push({ ...item, reason: row.reason });
    }
    return ranked;
  }

  return {
    ordered,
    present(ranking: Pick<CoordinatorRanking, "rows"> | null) {
      const needsYou = assisted ? applyRanking(ranking) : preview;
      const decisions = assisted
        ? [...needsYou, ...ordered.slice(preview.length)].filter((item) => item.action === "yes_no")
        : undefined;
      return { needsYou, decisions };
    },
  };
}
