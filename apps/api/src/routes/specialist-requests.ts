import { randomUUID } from "node:crypto";
import { type Database, managerSpecialistRequests as requests } from "@personal-os/database";
import {
  type SpecialistRequest,
  specialistPromptSchema,
  specialistResultSchema,
  specialistWorkspaceSchema,
} from "@personal-os/domain";
import { and, desc, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import { activeCoordinator } from "../agents/coordinator-grant.js";
import { AppError } from "../errors.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

type Row = typeof requests.$inferSelect;
function present(row: Row, now: Date): SpecialistRequest {
  const { id, workspace, prompt, answer } = row;
  return {
    id,
    workspace,
    prompt,
    answer,
    createdAt: row.createdAt.toISOString(),
    answeredAt: row.answeredAt?.toISOString() ?? null,
    status: row.answeredAt
      ? "answered"
      : row.leaseExpiresAt && row.leaseExpiresAt > now
        ? "processing"
        : "queued",
  };
}
export function registerSpecialistRequests(app: Hono<AppEnv>, db: Database, now: () => Date) {
  const root = "/v1/today/specialists/:workspace/requests";
  app.use("/v1/today/specialists/*", requireScope("today:delegate"), async (c, next) => {
    const workspace = specialistWorkspaceSchema.parse(
      c.req.param("workspace") ?? c.req.path.split("/")[4],
    );
    if (!c.get("principal").scopes.has(`${workspace}:read`))
      throw new AppError("forbidden", "Workspace permission required.");
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get(root, async (c) => {
    const rows = await db
      .select()
      .from(requests)
      .where(
        and(
          eq(requests.userId, c.get("principal").userId),
          eq(requests.workspace, specialistWorkspaceSchema.parse(c.req.param("workspace"))),
        ),
      )
      .orderBy(desc(requests.createdAt), desc(requests.id))
      .limit(50);
    return c.json({ requests: rows.map((row) => present(row, now())) });
  });
  app.post(root, requireScope("today:publish"), async (c) => {
    const workspace = specialistWorkspaceSchema.parse(c.req.param("workspace"));
    const { id, prompt } = await parseBody(c, specialistPromptSchema);
    const principal = c.get("principal");
    const { userId } = principal;
    const value = await db.transaction(async (tx) => {
      if (
        !principal.scopes.has(`${workspace}:write`) &&
        (principal.actorType !== "agent" || !(await activeCoordinator(tx, principal, now())))
      )
        throw new AppError("forbidden", "Workspace permission required.");
      await tx.insert(requests).values({ id, prompt, workspace, userId }).onConflictDoNothing();
      const [row] = await tx
        .select()
        .from(requests)
        .where(and(eq(requests.userId, userId), eq(requests.id, id)));
      if (!row || row.workspace !== workspace || row.prompt !== prompt)
        throw new AppError("conflict", "Request identifier already used.");
      return present(row, now());
    });
    return c.json(value);
  });
  async function update(
    userId: string,
    workspace: string | undefined,
    id: string | undefined,
    result?: z.infer<typeof specialistResultSchema>,
  ) {
    return db.transaction(async (tx) => {
      const target = and(
        eq(requests.userId, userId),
        eq(requests.workspace, specialistWorkspaceSchema.parse(workspace)),
        eq(requests.id, z.uuid().parse(id)),
      );
      const [row] = await tx.select().from(requests).where(target).for("update");
      if (!row) throw new AppError("not_found", "Specialist request unavailable.");
      const at = now();
      if (!result) {
        if (present(row, at).status !== "queued")
          throw new AppError("conflict", "Request is already claimed or answered.");
        const lease = randomUUID();
        await tx
          .update(requests)
          .set({ lease, leaseExpiresAt: new Date(at.getTime() + 5 * 60_000) })
          .where(target);
        return { lease };
      }
      if (row.lease !== result.lease) throw new AppError("conflict", "Request claim changed.");
      if (row.answeredAt) {
        if (row.answer !== result.answer)
          throw new AppError("conflict", "Request was answered already.");
        return present(row, at);
      }
      if (!row.leaseExpiresAt || row.leaseExpiresAt <= at)
        throw new AppError("conflict", "Request claim expired.");
      const [updated] = await tx
        .update(requests)
        .set({ answer: result.answer, answeredAt: at, leaseExpiresAt: null })
        .where(target)
        .returning();
      if (!updated) throw new AppError("conflict", "Request changed.");
      return present(updated, at);
    });
  }
  // Claiming and answering remain workspace operations, even for a request's author.
  app.use(`${root}/:id/*`, async (c, next) => {
    const workspace = specialistWorkspaceSchema.parse(c.req.param("workspace"));
    if (!c.get("principal").scopes.has(`${workspace}:write`))
      throw new AppError("forbidden", "Workspace permission required.");
    await next();
  });
  app.post(`${root}/:id/claim`, async (c) =>
    c.json(await update(c.get("principal").userId, c.req.param("workspace"), c.req.param("id"))),
  );
  app.put(`${root}/:id/result`, async (c) =>
    c.json(
      await update(
        c.get("principal").userId,
        c.req.param("workspace"),
        c.req.param("id"),
        await parseBody(c, specialistResultSchema),
      ),
    ),
  );
}
