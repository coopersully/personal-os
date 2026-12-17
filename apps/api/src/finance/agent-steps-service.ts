import { auditEvents, type Database, workspaceAgentStepOverlays } from "@personal-os/database";
import {
  emptyFinanceAgentStepOverlay,
  type FinanceAgentStepOverlay,
  type FinanceAgentSteps,
  financeAgentStepIds,
  financeAgentStepOverlaySchema,
  updateFinanceAgentStepsInputSchema,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import {
  describeFinanceAgentSteps,
  FINANCE_HOST_INSTRUCTION_VERSION,
} from "./automation-prompts.js";

type Reader = Pick<Database, "select">;
const where = (userId: string) =>
  and(
    eq(workspaceAgentStepOverlays.userId, userId),
    eq(workspaceAgentStepOverlays.workspace, "finances"),
  );

/** Drops choices for default steps nohmi no longer ships, so a removed step never blocks a run. */
function parseStoredOverlay(raw: unknown): FinanceAgentStepOverlay {
  const value = raw as { defaults?: Array<{ id?: unknown }>; added?: unknown };
  const known = new Set<unknown>(financeAgentStepIds);
  const parsed = financeAgentStepOverlaySchema.safeParse({
    ...value,
    defaults: (value?.defaults ?? []).filter((step) => known.has(step?.id)),
  });
  if (!parsed.success)
    throw new AppError("internal_error", "The saved Finance agent steps could not be read.");
  return parsed.data;
}

export async function readFinanceAgentStepOverlay(tx: Reader, userId: string) {
  const [row] = await tx.select().from(workspaceAgentStepOverlays).where(where(userId)).limit(1);
  return row
    ? { overlay: parseStoredOverlay(row.overlay), version: row.version, updatedAt: row.updatedAt }
    : { overlay: emptyFinanceAgentStepOverlay, version: 0, updatedAt: null };
}

function view(saved: Awaited<ReturnType<typeof readFinanceAgentStepOverlay>>): FinanceAgentSteps {
  return {
    version: saved.version,
    instructionVersion: FINANCE_HOST_INSTRUCTION_VERSION,
    steps: describeFinanceAgentSteps(saved.overlay),
    overlay: saved.overlay,
    updatedAt: saved.updatedAt?.toISOString() ?? null,
    authority: "person_steps_never_authorize",
  };
}

export function createFinanceAgentStepsService({ db, now }: { db: Database; now: () => Date }) {
  return {
    async get(userId: string) {
      return view(await readFinanceAgentStepOverlay(db, userId));
    },
    /** Human-only: the route refuses agent credentials before this runs. */
    async update(principal: Principal, raw: unknown, requestId: string) {
      if (principal.actorType !== "user")
        throw new AppError("forbidden", "Only the person can change the Finance agent's steps.");
      const input = updateFinanceAgentStepsInputSchema.parse(raw);
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(workspaceAgentStepOverlays)
          .where(where(principal.userId))
          .for("update");
        if ((current?.version ?? 0) !== input.expectedVersion)
          throw new AppError(
            "conflict",
            "The Finance agent's steps changed. Reload them before saving again.",
          );
        const at = now();
        const [saved] = current
          ? await tx
              .update(workspaceAgentStepOverlays)
              .set({ overlay: input.overlay, version: current.version + 1, updatedAt: at })
              .where(
                and(
                  where(principal.userId),
                  eq(workspaceAgentStepOverlays.version, current.version),
                ),
              )
              .returning()
          : await tx
              .insert(workspaceAgentStepOverlays)
              .values({
                userId: principal.userId,
                workspace: "finances",
                overlay: input.overlay,
                version: 1,
                createdAt: at,
                updatedAt: at,
              })
              .onConflictDoNothing()
              .returning();
        if (!saved)
          throw new AppError(
            "conflict",
            "The Finance agent's steps changed. Reload them before saving again.",
          );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finances.agent.steps_updated",
            before: current ? { overlay: current.overlay, version: current.version } : null,
            after: { overlay: input.overlay, version: saved.version },
            entityId: principal.userId,
            entityType: "workspace_agent_step_overlays",
            principal,
            requestId,
          }),
        );
        return view({ overlay: input.overlay, version: saved.version, updatedAt: saved.updatedAt });
      });
    },
  };
}
