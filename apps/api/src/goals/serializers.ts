import type { goals, motives } from "@personal-os/database";
import type { Goal, GoalLink, Motive } from "@personal-os/domain";

export function serializeGoal(
  row: typeof goals.$inferSelect,
  links: { items: GoalLink[]; complete: boolean } = { items: [], complete: true },
): Goal {
  return {
    createdAt: row.createdAt.toISOString(),
    description: row.description,
    horizon: row.horizon,
    id: row.id,
    links: links.items,
    linksComplete: links.complete,
    measure: row.measure,
    priority: row.priority,
    progress: row.progress,
    reviewCadence: row.reviewCadence,
    status: row.status,
    targetDate: row.targetDate,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeMotive(row: typeof motives.$inferSelect): Motive {
  return {
    createdAt: row.createdAt.toISOString(),
    detail: row.detail,
    id: row.id,
    isActive: row.isActive,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  };
}
