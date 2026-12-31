import type { Database } from "@personal-os/database";
import {
  type SearchableWorkspace,
  searchableWorkspaceSchema,
  type WorkspaceSearchQuery,
  workspaceSearchQuerySchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createAgentAccessWorkItemService } from "../agents/access-work-items.js";
import { workspaceSearchBudget } from "../read-budget.js";
import type { AppEnv, Principal } from "../types.js";
import { createWorkspaceSearchService } from "../workspace-search/service.js";
import { parseBody, requireFeatureAccess, requireScope } from "./support.js";
import { registerWorkspaceSettingsRoutes } from "./workspace-settings.js";

export function registerWorkspaceSearchRoutes({
  app,
  db,
  mutationContext,
  now = () => new Date(),
  workItems,
}: {
  app: Hono<AppEnv>;
  db: Database;
  now?: () => Date;
  workItems: ReturnType<typeof createAgentAccessWorkItemService>;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
}) {
  const search = createWorkspaceSearchService(db);
  registerWorkspaceSettingsRoutes({ app, db, mutationContext, now });
  const mailPath = "/v1/workspaces/mail/search";
  app.use("/v1/workspaces/:workspace/search", async (context, next) => {
    // A Mail POST carries private search text in JSON. It is the same read as GET.
    if (context.req.method === "POST" && context.req.path === mailPath) {
      return requireScope("mail:read")(context, next);
    }
    const workspace = searchableWorkspaceSchema.parse(context.req.param("workspace"));
    return requireFeatureAccess(workspace)(context, next);
  });
  const respond = async (
    context: Context<AppEnv>,
    workspace: SearchableWorkspace,
    query: WorkspaceSearchQuery,
  ) => {
    const principal = context.get("principal");
    if (workspace === "tasks") await requireScope("reminders:read")(context, async () => {});
    context.header("Cache-Control", "no-store");
    return workspaceSearchBudget(
      principal.userId,
      async () => {
        const reviews =
          query.kind === "content" || workspace === "notes"
            ? { items: [], unavailable: false }
            : await workItems.searchItems(principal, workspace, context.get("requestId")).then(
                ({ items, unavailableSources }) => ({
                  items,
                  unavailable: unavailableSources.length > 0,
                }),
                () => ({ items: [], unavailable: true }),
              );
        context.req.raw.signal.throwIfAborted();
        const result = await search.search(
          principal.userId,
          workspace,
          query,
          reviews.items,
          principal.actorType === "user",
        );
        return context.json({
          ...result,
          ...(reviews.unavailable ? { unavailable: ["reviews"] } : {}),
        });
      },
      context.req.raw.signal,
    );
  };
  app.get("/v1/workspaces/:workspace/search", (context) =>
    respond(
      context,
      searchableWorkspaceSchema.parse(context.req.param("workspace")),
      workspaceSearchQuerySchema.parse(context.req.query()),
    ),
  );
  app.post(mailPath, async (context) =>
    respond(context, "mail", await parseBody(context, workspaceSearchQuerySchema)),
  );
}
