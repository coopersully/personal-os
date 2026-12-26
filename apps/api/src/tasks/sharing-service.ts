import { randomBytes } from "node:crypto";
import {
  auditEvents,
  type Database,
  friendships,
  projectInvites,
  projectMembers,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import {
  type AssignTaskInput,
  type Friend,
  type Person,
  type ProjectInvite,
  type ProjectInviteLink,
  projectInviteLifetimeDays,
  type SharedProject,
  type SharedProjectMember,
  sharedProjectMemberLimit,
  type Task,
} from "@personal-os/domain";
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { requireDatabaseRecord } from "../database.js";
import { sha256 } from "../digest.js";
import { AppError } from "../errors.js";
import { auditSnapshot, serializeTask } from "../serialization.js";
import type { Principal } from "../types.js";
import { clearTaskReservation, sharedProjectOwner } from "./sharing-access.js";

type MutationContext = { principal: Principal; requestId: string };
type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Pick<Database, "select">;
type ProjectRow = typeof taskProjects.$inferSelect;
type InviteRow = typeof projectInvites.$inferSelect;

const dayMs = 24 * 60 * 60 * 1000;

function pair(a: string, b: string): { userLowId: string; userHighId: string } {
  return a < b ? { userLowId: a, userHighId: b } : { userLowId: b, userHighId: a };
}

/** Whether this person is one of those who blocked. Both people can have. */
const blockedBy = (row: typeof friendships.$inferSelect, userId: string) =>
  row.state === "blocked" && (row.blockedByBoth || row.blockedByUserId === userId);

/** Social actions change who can see a person's data, so only the person may take them. */
function requirePerson(context: MutationContext): void {
  if (context.principal.actorType !== "user") {
    throw new AppError("forbidden", "Only you can invite, join, remove or block people.", {
      code: "sharing_requires_person",
    });
  }
}

/**
 * Friends, invites and shared Project membership. A shared Project and its Tasks stay in the
 * owner's account; members reach them only through an active `project_members` row.
 */
export function createSharingService({ db, now }: { db: Database; now: () => Date }) {
  async function people(reader: Reader, ids: string[]): Promise<Map<string, Person>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await reader
      .select({ displayName: users.displayName, userId: users.id })
      .from(users)
      .where(inArray(users.id, unique));
    return new Map(rows.map((row) => [row.userId, row]));
  }

  async function person(reader: Reader, id: string): Promise<Person> {
    const found = (await people(reader, [id])).get(id);
    if (!found) throw new AppError("not_found", "That person was not found.");
    return found;
  }

  async function blocked(reader: Reader, a: string, b: string): Promise<boolean> {
    const [row] = await reader
      .select({ state: friendships.state })
      .from(friendships)
      .where(
        and(
          eq(friendships.userLowId, pair(a, b).userLowId),
          eq(friendships.userHighId, pair(a, b).userHighId),
        ),
      )
      .limit(1);
    return row?.state === "blocked";
  }

  async function activeMembers(reader: Reader, projectIds: string[]) {
    if (projectIds.length === 0) return [];
    return reader
      .select()
      .from(projectMembers)
      .where(and(inArray(projectMembers.projectId, projectIds), eq(projectMembers.state, "active")))
      .orderBy(asc(projectMembers.joinedAt));
  }

  async function ownedProject(reader: Reader, projectId: string, userId: string) {
    const [project] = await reader
      .select()
      .from(taskProjects)
      .where(
        and(
          eq(taskProjects.id, projectId),
          eq(taskProjects.userId, userId),
          isNull(taskProjects.deletedAt),
        ),
      )
      .limit(1);
    if (!project) throw new AppError("not_found", "The Project was not found.");
    return project;
  }

  /** The Project when the person owns it or is an active member of it. */
  async function accessibleProject(
    reader: Reader,
    projectId: string,
    userId: string,
  ): Promise<{ access: "owner" | "member"; project: ProjectRow }> {
    const ownerUserId = await sharedProjectOwner(reader, projectId, userId);
    const [project] = await reader
      .select()
      .from(taskProjects)
      .where(
        and(
          eq(taskProjects.id, projectId),
          eq(taskProjects.userId, ownerUserId ?? userId),
          isNull(taskProjects.deletedAt),
        ),
      )
      .limit(1);
    if (!project) throw new AppError("not_found", "The Project was not found.");
    return { access: ownerUserId ? "member" : "owner", project };
  }

  async function describe(
    reader: Reader,
    projects: ProjectRow[],
    userId: string,
  ): Promise<SharedProject[]> {
    if (projects.length === 0) return [];
    const ids = projects.map((project) => project.id);
    const members = await activeMembers(reader, ids);
    const counts = await reader
      .select({
        assignedToMe: sql<number>`count(*) FILTER (WHERE ${reminders.assigneeUserId} = ${userId})::int`,
        open: sql<number>`count(*)::int`,
        projectId: reminders.taskProjectId,
      })
      .from(reminders)
      .where(
        and(
          inArray(reminders.taskProjectId, ids),
          eq(reminders.kind, "task"),
          eq(reminders.taskLifecycle, "open"),
          isNull(reminders.deletedAt),
        ),
      )
      .groupBy(reminders.taskProjectId);
    const names = await people(reader, [
      ...projects.map((project) => project.userId),
      ...members.map((member) => member.memberUserId),
    ]);
    return projects.map((project) => {
      const owner = names.get(project.userId) ?? { displayName: "", userId: project.userId };
      const count = counts.find((row) => row.projectId === project.id);
      const roster: SharedProjectMember[] = [
        { ...owner, joinedAt: project.createdAt.toISOString(), role: "owner" },
        ...members
          .filter((member) => member.projectId === project.id)
          .map((member) => ({
            displayName: names.get(member.memberUserId)?.displayName ?? "",
            joinedAt: member.joinedAt.toISOString(),
            role: "member" as const,
            userId: member.memberUserId,
          })),
      ];
      return {
        access: project.userId === userId ? "owner" : "member",
        assignedToMeCount: count?.assignedToMe ?? 0,
        id: project.id,
        listId: project.listId,
        members: roster,
        name: project.name,
        notes: project.notes,
        openTaskCount: count?.open ?? 0,
        owner,
        targetDate: project.targetDate,
      };
    });
  }

  async function inviteProject(
    reader: Reader,
    projectId: string,
    ownerUserId: string,
    lock?: "share" | "update",
  ) {
    const target = and(
      eq(taskProjects.id, projectId),
      eq(taskProjects.userId, ownerUserId),
      isNull(taskProjects.deletedAt),
    );
    const query = reader
      .select({ project: taskProjects })
      .from(taskProjects)
      .innerJoin(
        taskLists,
        and(
          eq(taskLists.id, taskProjects.listId),
          eq(taskLists.userId, taskProjects.userId),
          eq(taskLists.availability, "active"),
          isNull(taskLists.deletedAt),
        ),
      )
      .where(target);
    if (!lock) return (await query)[0]?.project;

    // Match List archive and Project moves. Lock the parent first, then ensure
    // the Project still belongs to that same List after any wait.
    const [observed] = await query.for("share", { of: taskLists });
    if (!observed) return;
    const [project] = await reader
      .select()
      .from(taskProjects)
      .where(and(target, eq(taskProjects.listId, observed.project.listId)))
      .for(lock);
    return project;
  }

  async function projectToShare(tx: DbTransaction, projectId: string, ownerUserId: string) {
    const project = await inviteProject(tx, projectId, ownerUserId, "share");
    if (!project) throw new AppError("not_found", "The Project was not found.");
    if (project.availability !== "active" || project.lifecycle !== "open") {
      throw new AppError("conflict", "Only an open Project can be shared.");
    }
    return project;
  }

  async function openInviteProject(reader: Reader, invite: InviteRow, lock?: "update") {
    const project = await inviteProject(reader, invite.projectId, invite.ownerUserId, lock);
    return project?.availability === "active" && project.lifecycle === "open" ? project : undefined;
  }

  function inviteUnavailable(message = "This invite has expired or was already used.") {
    return new AppError("not_found", message, { code: "invite_unavailable" });
  }

  async function inviteView(
    reader: Reader,
    invite: InviteRow,
    project: ProjectRow,
  ): Promise<ProjectInvite> {
    const [described] = await describe(reader, [project], invite.ownerUserId);
    return {
      expiresAt: invite.expiresAt.toISOString(),
      id: invite.id,
      invitedBy: await person(reader, invite.invitedByUserId),
      members: (described?.members ?? []).map(({ displayName, userId }) => ({
        displayName,
        userId,
      })),
      openTaskCount: described?.openTaskCount ?? 0,
      projectId: project.id,
      projectName: project.name,
    };
  }

  /** Why an invite can't be used by `userId` right now, or null when it can. */
  async function inviteProblem(
    reader: Reader,
    invite: InviteRow | undefined,
    userId: string,
  ): Promise<AppError | null> {
    if (
      !invite ||
      invite.revokedAt ||
      invite.declinedAt ||
      invite.expiresAt <= now() ||
      invite.usedCount >= invite.maxUses ||
      (invite.inviteeUserId !== null && invite.inviteeUserId !== userId)
    ) {
      return inviteUnavailable();
    }
    if (invite.ownerUserId === userId) {
      return new AppError("conflict", "You own this Project.", { code: "invite_own_project" });
    }
    if (
      (await blocked(reader, userId, invite.ownerUserId)) ||
      (invite.invitedByUserId !== invite.ownerUserId &&
        (await blocked(reader, userId, invite.invitedByUserId)))
    ) {
      return inviteUnavailable();
    }
    return null;
  }

  function findInvite(
    reader: Reader,
    by: { token: string } | { inviteId: string },
    userId: string,
    found?: InviteRow,
  ) {
    // A link ID can appear in audit history. Only the token grants bearer access.
    const credential =
      "token" in by
        ? eq(projectInvites.tokenHash, sha256(by.token))
        : and(eq(projectInvites.id, by.inviteId), eq(projectInvites.inviteeUserId, userId));
    return reader
      .select()
      .from(projectInvites)
      .where(
        and(
          credential,
          found && eq(projectInvites.id, found.id),
          found && eq(projectInvites.projectId, found.projectId),
          found && eq(projectInvites.ownerUserId, found.ownerUserId),
        ),
      )
      .limit(1);
  }

  async function assertRoom(tx: DbTransaction, projectId: string): Promise<void> {
    const members = await activeMembers(tx, [projectId]);
    if (members.length + 1 >= sharedProjectMemberLimit) {
      throw new AppError(
        "conflict",
        `A shared Project holds up to ${sharedProjectMemberLimit} people.`,
        {
          code: "shared_project_full",
        },
      );
    }
  }

  async function audit(
    tx: DbTransaction,
    context: MutationContext,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
  ): Promise<void> {
    await tx.insert(auditEvents).values(
      auditValues({
        action,
        after: auditSnapshot(after) ?? {},
        before: null,
        entityId,
        entityType: "shared_project",
        ...context,
      }),
    );
  }

  /** Clear what a departing member held: their assignments and the time they planned. */
  async function releaseMember(tx: DbTransaction, project: ProjectRow, memberUserId: string) {
    await tx
      .update(reminders)
      .set({
        assigneeUserId: null,
        ...clearTaskReservation(),
        taskRevision: sql`${reminders.taskRevision} + 1`,
        updatedAt: now(),
      })
      .where(
        and(
          eq(reminders.userId, project.userId),
          eq(reminders.taskProjectId, project.id),
          eq(reminders.kind, "task"),
          eq(reminders.assigneeUserId, memberUserId),
        ),
      );
  }

  async function endMembership(
    tx: DbTransaction,
    project: ProjectRow,
    memberUserId: string,
    state: "left" | "removed",
  ): Promise<boolean> {
    const changedAt = now();
    const ended = await tx
      .update(projectMembers)
      .set({ leftAt: changedAt, state, updatedAt: changedAt })
      .where(
        and(
          eq(projectMembers.projectId, project.id),
          eq(projectMembers.memberUserId, memberUserId),
          eq(projectMembers.state, "active"),
        ),
      )
      .returning();
    if (ended.length === 0) return false;
    await releaseMember(tx, project, memberUserId);
    return true;
  }

  // Serialize with block() even for strangers with no friendship row yet. A block
  // that wins the race must never be overwritten. Failed joins roll this back.
  async function befriend(tx: DbTransaction, a: string, b: string): Promise<void> {
    const [active] = await tx
      .insert(friendships)
      .values({ ...pair(a, b), state: "active" })
      .onConflictDoUpdate({
        target: [friendships.userLowId, friendships.userHighId],
        set: { state: "active" },
        setWhere: eq(friendships.state, "active"),
      })
      .returning({ state: friendships.state });
    if (!active) throw inviteUnavailable();
  }

  async function listSharedProjects(userId: string): Promise<SharedProject[]> {
    const memberOf = await db
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(and(eq(projectMembers.memberUserId, userId), eq(projectMembers.state, "active")));
    const ownedShared = await db
      .selectDistinct({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(and(eq(projectMembers.ownerUserId, userId), eq(projectMembers.state, "active")));
    const ids = [...memberOf, ...ownedShared].map((row) => row.projectId);
    if (ids.length === 0) return [];
    const projects = await db
      .select()
      .from(taskProjects)
      .where(
        and(
          inArray(taskProjects.id, ids),
          isNull(taskProjects.deletedAt),
          eq(taskProjects.availability, "active"),
        ),
      )
      .orderBy(asc(taskProjects.name));
    return describe(db, projects, userId);
  }

  return {
    listSharedProjects,

    async getSharedProject(projectId: string, userId: string): Promise<SharedProject> {
      const { project } = await accessibleProject(db, projectId, userId);
      const [described] = await describe(db, [project], userId);
      if (!described) throw new AppError("not_found", "The Project was not found.");
      return described;
    },

    async createInviteLink(
      projectId: string,
      context: MutationContext,
    ): Promise<ProjectInviteLink> {
      requirePerson(context);
      return db.transaction(async (tx) => {
        const project = await projectToShare(tx, projectId, context.principal.userId);
        await assertRoom(tx, project.id);
        const token = randomBytes(24).toString("base64url");
        const invite = requireDatabaseRecord(
          (
            await tx
              .insert(projectInvites)
              .values({
                expiresAt: new Date(now().getTime() + projectInviteLifetimeDays * dayMs),
                invitedByUserId: context.principal.userId,
                ownerUserId: project.userId,
                projectId: project.id,
                tokenHash: sha256(token),
              })
              .returning()
          )[0],
          "The invite could not be created.",
        );
        await audit(tx, context, "shared_project.link_created", project.id, {
          inviteId: invite.id,
        });
        return { expiresAt: invite.expiresAt.toISOString(), id: invite.id, token };
      });
    },

    async inviteFriend(
      projectId: string,
      friendUserId: string,
      context: MutationContext,
    ): Promise<ProjectInvite> {
      requirePerson(context);
      const userId = context.principal.userId;
      return db.transaction(async (tx) => {
        const project = await projectToShare(tx, projectId, userId);
        // A concurrent block either wins here or revokes the newly committed invite.
        const [friendship] = await tx
          .select()
          .from(friendships)
          .where(
            and(
              eq(friendships.userLowId, pair(userId, friendUserId).userLowId),
              eq(friendships.userHighId, pair(userId, friendUserId).userHighId),
              eq(friendships.state, "active"),
            ),
          )
          .for("share");
        if (!friendship || friendUserId === userId) {
          throw new AppError("not_found", "That friend was not found.");
        }
        if ((await sharedProjectOwner(tx, project.id, friendUserId)) !== null) {
          throw new AppError("conflict", "They're already in this Project.", {
            code: "already_member",
          });
        }
        await assertRoom(tx, project.id);
        const invite = requireDatabaseRecord(
          (
            await tx
              .insert(projectInvites)
              .values({
                expiresAt: new Date(now().getTime() + projectInviteLifetimeDays * dayMs),
                invitedByUserId: userId,
                inviteeUserId: friendUserId,
                ownerUserId: project.userId,
                projectId: project.id,
              })
              .returning()
          )[0],
          "The invite could not be created.",
        );
        await audit(tx, context, "shared_project.friend_invited", project.id, {
          inviteId: invite.id,
          inviteeUserId: friendUserId,
        });
        return inviteView(tx, invite, project);
      });
    },

    async previewInvite(token: string, userId: string): Promise<ProjectInvite> {
      const [invite] = await findInvite(db, { token }, userId);
      const problem = await inviteProblem(db, invite, userId);
      if (problem || !invite) throw problem;
      const project = await openInviteProject(db, invite);
      if (!project) throw inviteUnavailable("This Project is no longer shared.");
      return inviteView(db, invite, project);
    },

    async listPendingInvites(userId: string): Promise<ProjectInvite[]> {
      const rows = await db
        .select()
        .from(projectInvites)
        .where(
          and(
            eq(projectInvites.inviteeUserId, userId),
            gt(projectInvites.expiresAt, now()),
            isNull(projectInvites.revokedAt),
            isNull(projectInvites.declinedAt),
            lt(projectInvites.usedCount, projectInvites.maxUses),
          ),
        )
        .orderBy(asc(projectInvites.createdAt));
      const open: ProjectInvite[] = [];
      for (const invite of rows) {
        if ((await sharedProjectOwner(db, invite.projectId, userId)) !== null) continue;
        if (await inviteProblem(db, invite, userId)) continue;
        const project = await openInviteProject(db, invite);
        if (project) open.push(await inviteView(db, invite, project));
      }
      return open;
    },

    async acceptInvite(
      by: { token: string } | { inviteId: string },
      context: MutationContext,
    ): Promise<SharedProject> {
      requirePerson(context);
      const userId = context.principal.userId;
      return db.transaction(async (tx) => {
        const [found] = await findInvite(tx, by, userId);
        const initialProblem = await inviteProblem(tx, found, userId);
        if (initialProblem || !found) throw initialProblem;

        // Serialize the capacity check across distinct invitations. Take the friendship
        // locks before the invite, in the same order as block() revokes direct invites.
        const project = await openInviteProject(tx, found, "update");
        if (!project) throw inviteUnavailable("This Project is no longer shared.");
        // On replay keep membership stable through disclosure without recreating a
        // removed friendship. A concurrent block removes this same row's access.
        const [already] = await tx
          .select({ member: projectMembers.memberUserId })
          .from(projectMembers)
          .where(
            and(
              eq(projectMembers.projectId, project.id),
              eq(projectMembers.memberUserId, userId),
              eq(projectMembers.state, "active"),
            ),
          )
          .for("share");
        if (!already) {
          for (const other of [...new Set([project.userId, found.invitedByUserId])].sort()) {
            await befriend(tx, userId, other);
          }
        }

        const [invite] = await findInvite(tx, by, userId, found).for("update");
        const problem = await inviteProblem(tx, invite, userId);
        if (problem || !invite) throw problem;
        if (!already) {
          await assertRoom(tx, project.id);
          const joinedAt = now();
          await tx
            .insert(projectMembers)
            .values({
              joinedAt,
              memberUserId: userId,
              ownerUserId: project.userId,
              projectId: project.id,
              state: "active",
            })
            .onConflictDoUpdate({
              set: { joinedAt, leftAt: null, state: "active", updatedAt: joinedAt },
              target: [projectMembers.projectId, projectMembers.memberUserId],
            });
          // An existing membership row may itself have been locked during the upsert.
          if (invite.expiresAt <= now()) throw inviteUnavailable();
          await tx
            .update(projectInvites)
            .set({ usedCount: sql`${projectInvites.usedCount} + 1` })
            .where(eq(projectInvites.id, invite.id));
          await audit(tx, context, "shared_project.joined", project.id, { inviteId: invite.id });
        }
        const [described] = await describe(tx, [project], userId);
        if (!described) throw new AppError("internal_error", "The Project could not be read.");
        return described;
      });
    },

    async declineInvite(inviteId: string, context: MutationContext): Promise<void> {
      requirePerson(context);
      await db.transaction(async (tx) => {
        const [pending] = await tx
          .select({ expiresAt: projectInvites.expiresAt })
          .from(projectInvites)
          .where(
            and(
              eq(projectInvites.id, inviteId),
              eq(projectInvites.inviteeUserId, context.principal.userId),
              eq(projectInvites.usedCount, 0),
              isNull(projectInvites.revokedAt),
              isNull(projectInvites.declinedAt),
            ),
          )
          .for("update");
        // Check the clock after waiting for any competing response to this invite.
        const declinedAt = now();
        if (!pending || pending.expiresAt <= declinedAt) {
          throw new AppError("not_found", "That invite was not found.");
        }
        await tx.update(projectInvites).set({ declinedAt }).where(eq(projectInvites.id, inviteId));
      });
    },

    async leave(projectId: string, context: MutationContext): Promise<void> {
      requirePerson(context);
      await db.transaction(async (tx) => {
        const { access, project } = await accessibleProject(
          tx,
          projectId,
          context.principal.userId,
        );
        if (access === "owner") {
          throw new AppError("conflict", "You own this Project. Remove people instead.");
        }
        await endMembership(tx, project, context.principal.userId, "left");
        await audit(tx, context, "shared_project.left", project.id, {});
      });
    },

    async removeMember(
      projectId: string,
      memberUserId: string,
      context: MutationContext,
    ): Promise<SharedProject> {
      requirePerson(context);
      return db.transaction(async (tx) => {
        const project = await ownedProject(tx, projectId, context.principal.userId);
        if (!(await endMembership(tx, project, memberUserId, "removed"))) {
          throw new AppError("not_found", "They're not in this Project.");
        }
        await audit(tx, context, "shared_project.member_removed", project.id, { memberUserId });
        const [described] = await describe(tx, [project], context.principal.userId);
        if (!described) throw new AppError("internal_error", "The Project could not be read.");
        return described;
      });
    },

    async assignTask(
      taskId: string,
      input: AssignTaskInput,
      context: MutationContext,
    ): Promise<Task> {
      const userId = context.principal.userId;
      return db.transaction(async (tx) => {
        // Observe the Task without locking it. Hold its Project, then the active
        // roster (at most seven guests) in stable order before the Task. Removal
        // also locks membership before releasing a person's assignments.
        const [project] = await tx
          .select({ id: taskProjects.id, ownerId: taskProjects.userId })
          .from(reminders)
          .innerJoin(
            taskProjects,
            and(
              eq(taskProjects.id, reminders.taskProjectId),
              eq(taskProjects.userId, reminders.userId),
              isNull(taskProjects.deletedAt),
            ),
          )
          .where(
            and(eq(reminders.id, taskId), eq(reminders.kind, "task"), isNull(reminders.deletedAt)),
          )
          .for("share", { of: taskProjects });
        if (!project) throw new AppError("not_found", "The Task was not found.");
        const members = await tx
          .select({ memberUserId: projectMembers.memberUserId })
          .from(projectMembers)
          .where(
            and(
              eq(projectMembers.projectId, project.id),
              eq(projectMembers.ownerUserId, project.ownerId),
              eq(projectMembers.state, "active"),
            ),
          )
          .orderBy(asc(projectMembers.memberUserId))
          .for("share");
        if (
          project.ownerId !== userId &&
          !members.some((member) => member.memberUserId === userId)
        ) {
          throw new AppError("not_found", "The Task was not found.");
        }
        const [task] = await tx
          .select()
          .from(reminders)
          .where(
            and(
              eq(reminders.id, taskId),
              eq(reminders.kind, "task"),
              eq(reminders.userId, project.ownerId),
              eq(reminders.taskProjectId, project.id),
              isNull(reminders.deletedAt),
            ),
          )
          .for("update");
        if (!task || task.taskRevision === null) {
          throw new AppError("not_found", "The Task was not found.");
        }
        if (input.expectedRevision !== undefined && input.expectedRevision !== task.taskRevision) {
          throw new AppError("conflict", "The Task changed. Refresh and try again.", {
            code: "revision_conflict",
            currentRevision: task.taskRevision,
          });
        }
        if (members.length === 0) {
          throw new AppError("conflict", "Only a Task in a shared Project can be assigned.", {
            code: "project_not_shared",
          });
        }
        const assignee = input.assigneeUserId;
        if (
          assignee !== null &&
          assignee !== task.userId &&
          !members.some((member) => member.memberUserId === assignee)
        ) {
          throw new AppError("invalid_request", "You can only assign someone in this Project.", {
            code: "assignee_not_member",
          });
        }
        if (assignee === task.assigneeUserId) return serializeTask(task, userId);
        const changedAt = now();
        const after = requireDatabaseRecord(
          (
            await tx
              .update(reminders)
              .set({
                assigneeUserId: assignee,
                // Planned time belongs to whoever held the Task.
                ...clearTaskReservation(),
                taskRevision: task.taskRevision + 1,
                updatedAt: changedAt,
              })
              .where(and(eq(reminders.id, task.id), eq(reminders.taskRevision, task.taskRevision)))
              .returning()
          )[0],
          "The Task could not be assigned.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "task.assigned",
            after: auditSnapshot({ assigneeUserId: assignee, id: task.id }) ?? {},
            before: auditSnapshot({ assigneeUserId: task.assigneeUserId, id: task.id }) ?? {},
            entityId: task.id,
            entityType: "task",
            ...context,
          }),
        );
        return serializeTask(after, userId);
      });
    },

    async listFriends(userId: string): Promise<{ blocked: Person[]; friends: Friend[] }> {
      const rows = await db
        .select()
        .from(friendships)
        .where(or(eq(friendships.userLowId, userId), eq(friendships.userHighId, userId)));
      const other = (row: (typeof rows)[number]) =>
        row.userLowId === userId ? row.userHighId : row.userLowId;
      const names = await people(db, rows.map(other));
      const shared = await listSharedProjects(userId);
      const friends: Friend[] = rows
        .filter((row) => row.state === "active")
        .map((row) => {
          const id = other(row);
          return {
            displayName: names.get(id)?.displayName ?? "",
            sharedProjects: shared
              .filter((project) => project.members.some((member) => member.userId === id))
              .map((project) => ({ id: project.id, name: project.name })),
            since: row.createdAt.toISOString(),
            userId: id,
          };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      const blockedPeople = rows
        .filter((row) => blockedBy(row, userId))
        .map((row) => names.get(other(row)) ?? { displayName: "", userId: other(row) });
      return { blocked: blockedPeople, friends };
    },

    async removeFriend(friendUserId: string, context: MutationContext): Promise<void> {
      requirePerson(context);
      const key = pair(context.principal.userId, friendUserId);
      const removed = await db
        .delete(friendships)
        .where(
          and(
            eq(friendships.userLowId, key.userLowId),
            eq(friendships.userHighId, key.userHighId),
            eq(friendships.state, "active"),
          ),
        )
        .returning();
      if (removed.length === 0) throw new AppError("not_found", "That friend was not found.");
    },

    /** Block someone: they lose your Projects, you leave theirs, and their invites stop. */
    async block(otherUserId: string, context: MutationContext): Promise<void> {
      requirePerson(context);
      const userId = context.principal.userId;
      if (otherUserId === userId)
        throw new AppError("invalid_request", "You can't block yourself.");
      await person(db, otherUserId);
      await db.transaction(async (tx) => {
        const changedAt = now();
        await tx
          .insert(friendships)
          .values({ ...pair(userId, otherUserId), blockedByUserId: userId, state: "blocked" })
          .onConflictDoUpdate({
            // Each person's block is kept beside the other's, so neither can lift both.
            set: {
              blockedByBoth: sql`${friendships.blockedByBoth} OR ${friendships.blockedByUserId} IS DISTINCT FROM ${userId} AND ${friendships.state} = 'blocked'`,
              blockedByUserId: sql`coalesce(${friendships.blockedByUserId}, ${userId})`,
              state: "blocked",
              updatedAt: changedAt,
            },
            target: [friendships.userLowId, friendships.userHighId],
          });
        const shared = await tx
          .select()
          .from(projectMembers)
          .where(
            and(
              eq(projectMembers.state, "active"),
              or(
                and(
                  eq(projectMembers.ownerUserId, otherUserId),
                  eq(projectMembers.memberUserId, userId),
                ),
                and(
                  eq(projectMembers.ownerUserId, userId),
                  eq(projectMembers.memberUserId, otherUserId),
                ),
              ),
            ),
          );
        for (const membership of shared) {
          const [project] = await tx
            .select()
            .from(taskProjects)
            .where(
              and(
                eq(taskProjects.id, membership.projectId),
                eq(taskProjects.userId, membership.ownerUserId),
              ),
            );
          if (project) await endMembership(tx, project, membership.memberUserId, "removed");
        }
        await tx
          .update(projectInvites)
          .set({ revokedAt: changedAt })
          .where(
            and(
              isNull(projectInvites.revokedAt),
              or(
                and(
                  eq(projectInvites.invitedByUserId, otherUserId),
                  eq(projectInvites.inviteeUserId, userId),
                ),
                and(
                  eq(projectInvites.invitedByUserId, userId),
                  eq(projectInvites.inviteeUserId, otherUserId),
                ),
              ),
            ),
          );
      });
    },

    async unblock(otherUserId: string, context: MutationContext): Promise<void> {
      requirePerson(context);
      const { userId } = context.principal;
      const key = pair(userId, otherUserId);
      const both = and(
        eq(friendships.userLowId, key.userLowId),
        eq(friendships.userHighId, key.userHighId),
      );
      await db.transaction(async (tx) => {
        const [row] = await tx.select().from(friendships).where(both).for("update");
        if (!row || !blockedBy(row, userId))
          throw new AppError("not_found", "That person isn't blocked.");
        if (row.blockedByBoth)
          await tx
            .update(friendships)
            .set({ blockedByBoth: false, blockedByUserId: otherUserId, updatedAt: now() })
            .where(both);
        else await tx.delete(friendships).where(both);
      });
    },
  };
}
