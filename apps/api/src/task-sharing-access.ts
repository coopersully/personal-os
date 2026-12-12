import { type Database, projectMembers, taskProjects } from "@personal-os/database";
import { and, eq, isNull, type SQL, sql } from "drizzle-orm";

type Reader = Pick<Database, "select">;

/**
 * The owner of a Project that `userId` belongs to as an active member, or null. This is the one
 * place a person reaches into another account's Tasks; every shared read and write starts here.
 */
export async function sharedProjectOwner(
  db: Reader,
  projectId: string,
  userId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ ownerUserId: projectMembers.ownerUserId })
    .from(projectMembers)
    .innerJoin(
      taskProjects,
      and(
        eq(taskProjects.id, projectMembers.projectId),
        eq(taskProjects.userId, projectMembers.ownerUserId),
      ),
    )
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.memberUserId, userId),
        eq(projectMembers.state, "active"),
        isNull(taskProjects.deletedAt),
      ),
    )
    .limit(1);
  return row?.ownerUserId ?? null;
}

/** Whether a Project currently has anyone besides its owner. */
export async function projectIsShared(db: Reader, projectId: string): Promise<boolean> {
  const [row] = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.state, "active")))
    .limit(1);
  return row !== undefined;
}

/** SQL: the Project ids `userId` is an active member of (not the ones they own). */
export function memberProjectIds(userId: string): SQL {
  return sql`(SELECT ${projectMembers.projectId} FROM ${projectMembers}
    WHERE ${projectMembers.memberUserId} = ${userId} AND ${projectMembers.state} = 'active')`;
}
