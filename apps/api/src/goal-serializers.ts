import type { goals, motives } from "@personal-os/database";
import type { Goal, Motive } from "@personal-os/domain";

export function serializeGoal(row: typeof goals.$inferSelect): Goal {
  return {
    createdAt: row.createdAt.toISOString(),
    description: row.description,
    id: row.id,
    progress: row.progress,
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
