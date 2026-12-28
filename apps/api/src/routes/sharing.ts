import {
  assignTaskInputSchema,
  idSchema,
  inviteFriendInputSchema,
  inviteTokenInputSchema,
  removeMemberInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createSharingService } from "../tasks/sharing-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireFeatureAccess } from "./support.js";

type MutationContext = { principal: Principal; requestId: string };

type SharingRouteOptions = {
  app: Hono<AppEnv>;
  mutationContext: (context: Context<AppEnv>) => MutationContext;
  sharing: ReturnType<typeof createSharingService>;
};

const routeId = (context: Context<AppEnv>, name = "id") => idSchema.parse(context.req.param(name));

/** Friends, invites and shared Projects. Social actions are refused to agents in the service. */
export function registerSharingRoutes({ app, mutationContext, sharing }: SharingRouteOptions) {
  const requireTasksAccess = requireFeatureAccess("tasks");
  for (const path of [
    "/v1/shared-projects",
    "/v1/shared-projects/*",
    "/v1/shared-tasks/*",
    "/v1/project-invites",
    "/v1/project-invites/*",
    "/v1/friends",
    "/v1/friends/*",
  ]) {
    app.use(path, requireTasksAccess);
  }
  const userId = (context: Context<AppEnv>) => context.get("principal").userId;

  app.get("/v1/shared-projects", async (context) =>
    context.json({ projects: await sharing.listSharedProjects(userId(context)) }),
  );
  app.get("/v1/shared-projects/:id", async (context) =>
    context.json({ project: await sharing.getSharedProject(routeId(context), userId(context)) }),
  );
  app.post("/v1/shared-projects/:id/invite-link", async (context) =>
    context.json(
      { link: await sharing.createInviteLink(routeId(context), mutationContext(context)) },
      201,
    ),
  );
  app.post("/v1/shared-projects/:id/invites", async (context) => {
    const { friendUserId } = await parseBody(context, inviteFriendInputSchema);
    return context.json(
      {
        invite: await sharing.inviteFriend(
          routeId(context),
          friendUserId,
          mutationContext(context),
        ),
      },
      201,
    );
  });
  app.post("/v1/shared-projects/:id/leave", async (context) => {
    await sharing.leave(routeId(context), mutationContext(context));
    return context.body(null, 204);
  });
  app.post("/v1/shared-projects/:id/remove-member", async (context) => {
    const { memberUserId } = await parseBody(context, removeMemberInputSchema);
    return context.json({
      project: await sharing.removeMember(routeId(context), memberUserId, mutationContext(context)),
    });
  });
  app.post("/v1/shared-tasks/:id/assign", async (context) =>
    context.json({
      task: await sharing.assignTask(
        routeId(context),
        await parseBody(context, assignTaskInputSchema),
        mutationContext(context),
      ),
    }),
  );

  app.get("/v1/project-invites", async (context) =>
    context.json({ invites: await sharing.listPendingInvites(userId(context)) }),
  );
  app.post("/v1/project-invites/preview", async (context) => {
    const { token } = await parseBody(context, inviteTokenInputSchema);
    return context.json({ invite: await sharing.previewInvite(token, userId(context)) });
  });
  app.post("/v1/project-invites/accept", async (context) => {
    const { token } = await parseBody(context, inviteTokenInputSchema);
    return context.json({
      project: await sharing.acceptInvite({ token }, mutationContext(context)),
    });
  });
  app.post("/v1/project-invites/:id/accept", async (context) =>
    context.json({
      project: await sharing.acceptInvite({ inviteId: routeId(context) }, mutationContext(context)),
    }),
  );
  app.post("/v1/project-invites/:id/decline", async (context) => {
    await sharing.declineInvite(routeId(context), mutationContext(context));
    return context.body(null, 204);
  });

  app.get("/v1/friends", async (context) =>
    context.json(await sharing.listFriends(userId(context))),
  );
  app.delete("/v1/friends/:userId", async (context) => {
    await sharing.removeFriend(routeId(context, "userId"), mutationContext(context));
    return context.body(null, 204);
  });
  app.post("/v1/friends/:userId/block", async (context) => {
    await sharing.block(routeId(context, "userId"), mutationContext(context));
    return context.body(null, 204);
  });
  app.post("/v1/friends/:userId/unblock", async (context) => {
    await sharing.unblock(routeId(context, "userId"), mutationContext(context));
    return context.body(null, 204);
  });
}
