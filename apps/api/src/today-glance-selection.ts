import {
  type CoordinatorRanking,
  coordinatorRankingSchema,
  type DayClock,
  orderDay,
  orderTodayGlanceItems,
  sameDayRank,
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  type TodayGlanceItem,
} from "@personal-os/domain";

/** With an agent the whole set is ranked by consequence; without one the fixed order stands.
 * Select before consulting the coordinator. The complete order remains available for
 * decisions and checklist exclusion even when ordering suggestions are unavailable. */
export function selectToday(items: readonly TodayGlanceItem[], assisted: boolean, clock: DayClock) {
  const unique = new Map(items.map((item) => [item.id, item]));
  const ordered = assisted
    ? orderDay([...unique.values()], clock)
    : orderTodayGlanceItems([...unique.values()]);
  const preview = ordered.slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT);

  function applyRanking(ranking: Pick<CoordinatorRanking, "rows"> | null) {
    const parsed = coordinatorRankingSchema.shape.rows.safeParse(ranking?.rows);
    if (!parsed.success || parsed.data.length !== preview.length) return preview;
    const ranked: TodayGlanceItem[] = [];
    for (const [index, row] of parsed.data.entries()) {
      const item = unique.get(row.id);
      const existing = preview[index];
      if (!item || !existing || !preview.includes(item) || !sameDayRank(item, existing, clock))
        return preview;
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
