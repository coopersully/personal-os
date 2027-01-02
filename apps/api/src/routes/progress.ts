import {
  type ProgressWorkspace,
  progressMeasureKeySchema,
  progressWorkspaceSchema,
  restProgressSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import { missingScope } from "../auth/google-agent-access.js";
import { AppError } from "../errors.js";
import { type createProgressService, progressScopes } from "../progress/progress-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

const recordsQuery = z.strictObject({ measure: progressMeasureKeySchema, period: z.iso.date() });

function readable(principal: Principal, value: string | undefined): ProgressWorkspace {
  const workspace = progressWorkspaceSchema.parse(value);
  if (!principal.scopes.has(progressScopes[workspace]))
    throw missingScope(principal, progressScopes[workspace]);
  return workspace;
}

/** How each workspace is going, and the records behind every number. */
export function registerProgressRoutes(
  app: Hono<AppEnv>,
  {
    onFailure,
    progress,
  }: {
    onFailure: (workspace: ProgressWorkspace, error: unknown, requestId: string) => void;
    progress: ReturnType<typeof createProgressService>;
  },
) {
  app.get("/v1/progress", requireScope("today:read"), async (c) => {
    z.strictObject({}).parse(c.req.query());
    c.header("Cache-Control", "no-store");
    return c.json(
      await progress.overview(c.get("principal"), (workspace, error) =>
        onFailure(workspace, error, c.get("requestId")),
      ),
    );
  });
  app.put("/v1/progress/rest", requireHuman, async (c) => {
    const { kind, resting } = await parseBody(c, restProgressSchema);
    await progress.rest(c.get("principal").userId, kind, resting);
    return c.json({ resting });
  });
  app.get("/v1/progress/:workspace", async (c) => {
    const principal = c.get("principal");
    const workspace = readable(principal, c.req.param("workspace"));
    c.header("Cache-Control", "no-store");
    return c.json(await progress.workspace(principal, workspace));
  });
  app.get("/v1/progress/:workspace/records", async (c) => {
    const principal = c.get("principal");
    const workspace = readable(principal, c.req.param("workspace"));
    const { measure, period } = recordsQuery.parse(c.req.query());
    if (workspace === "finances")
      throw new AppError("not_found", "Each month’s records are on its page in Finances.");
    c.header("Cache-Control", "no-store");
    return c.json(await progress.records(principal, workspace, measure, period));
  });
}
