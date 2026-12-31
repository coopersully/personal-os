import {
  changeMailViewSchema,
  createManagedMailListSchema,
  idSchema,
  isManagedMailHostScopeSet,
  isoDateTimeSchema,
  publishMailStatusSchema,
  readManagedMailListSchema,
  sendManagedMailDecisionSchema,
  updateManagedMailDecisionSchema,
  updateManagedMailListSchema,
  updateManagedMailProfileSchema,
  upsertManagedMailDecisionSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { createManagedMailService } from "../mail/managed-service.js";
import type { createMailService } from "../mail/service.js";
import type { AppEnv, Principal } from "../types.js";
import {
  parseBody,
  parseOptionalBody,
  personOrDirectedAgent,
  requireHuman,
  requireScope,
} from "./support.js";

export function registerManagedMailRoutes(
  app: Hono<AppEnv>,
  service: ReturnType<typeof createManagedMailService>,
  mail: ReturnType<typeof createMailService>,
  mutationContext: (c: Context<AppEnv>) => { principal: Principal; requestId: string },
) {
  const path = "/v1/mail/managed";
  const principal = (c: Context<AppEnv>) => c.get("principal");
  const id = (c: Context<AppEnv>) => idSchema.parse(c.req.param("id"));
  app.get(`${path}/state`, async (c) => c.json(await service.state(principal(c).userId)));
  app.get(`${path}/views`, requireScope("mail:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await service.views(principal(c)));
  });
  app.patch(`${path}/views`, requireScope("mail:read"), requireScope("mail:write"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await service.updateViews(mutationContext(c), await parseBody(c, changeMailViewSchema)),
    );
  });
  app.get(`${path}/calibration`, requireHuman, async (c) =>
    c.json({ candidates: await service.calibration(principal(c).userId) }),
  );
  app.get(`${path}/statuses`, async (c) =>
    c.json(
      await service.statusHistory(
        principal(c).userId,
        isoDateTimeSchema.optional().parse(c.req.query("before")),
      ),
    ),
  );
  app.post(`${path}/statuses`, async (c) =>
    c.json({
      status: await service.publishStatus(
        principal(c),
        await parseBody(c, publishMailStatusSchema),
      ),
    }),
  );
  const change = personOrDirectedAgent("mail:write");
  // The Mail agent reads what strangers write, so it never rewrites its own instructions or deletes
  // a list. Its grant looks like any Mail-only app's, so neither can.
  const beyondMailOnly = ({ actorType, scopes }: AppEnv["Variables"]["principal"]) => {
    if (actorType === "agent" && isManagedMailHostScopeSet([...scopes]))
      throw new AppError("forbidden", "This needs an app with more than Mail access.");
  };
  app.patch(`${path}/profile`, change, async (c) => {
    beyondMailOnly(principal(c));
    const userId = principal(c).userId;
    const input = await parseBody(c, updateManagedMailProfileSchema);
    const profile = await service.updateProfile(userId, input, mutationContext(c));
    // Finishing setup seeds learned habits from mail history. The profile is already saved, and
    // the learning state rebuilds itself on its next read, so a failed seed does not fail setup.
    if (input.setupComplete) await mail.learning.refresh(userId).catch(() => undefined);
    return c.json({ profile });
  });
  app.post(`${path}/lists`, async (c) =>
    c.json(
      {
        list: await service.createList(
          principal(c),
          await parseBody(c, createManagedMailListSchema),
        ),
      },
      201,
    ),
  );
  app.patch(`${path}/lists/:id`, async (c) =>
    c.json({
      list: await service.updateList(
        principal(c),
        id(c),
        await parseBody(c, updateManagedMailListSchema),
      ),
    }),
  );
  app.post(`${path}/lists/:id/messages`, async (c) =>
    c.json({
      list: await service.link(
        principal(c),
        id(c),
        (await parseBody(c, z.object({ messageId: idSchema }))).messageId,
      ),
    }),
  );
  app.delete(`${path}/lists/:id/messages/:messageId`, async (c) =>
    c.json({
      list: await service.link(principal(c), id(c), idSchema.parse(c.req.param("messageId")), true),
    }),
  );
  app.delete(`${path}/lists/:id`, change, async (c) => {
    beyondMailOnly(principal(c));
    await service.deleteList(principal(c).userId, id(c), mutationContext(c));
    return c.body(null, 204);
  });
  app.patch(`${path}/lists/:id/read`, change, async (c) => {
    const { read, expectedUpdatedAt } = await parseOptionalBody(c, readManagedMailListSchema);
    return c.json({
      list: await service.readList(principal(c).userId, id(c), read, expectedUpdatedAt),
    });
  });
  app.get(`${path}/decisions/:id`, async (c) =>
    c.json({ decision: await service.getDecision(principal(c).userId, id(c)) }),
  );
  app.put(`${path}/decisions/:id`, async (c) =>
    c.json({
      decision: await service.upsert(
        principal(c),
        id(c),
        await parseBody(c, upsertManagedMailDecisionSchema),
      ),
    }),
  );
  app.patch(`${path}/decisions/:id`, change, async (c) => {
    const input = await parseBody(c, updateManagedMailDecisionSchema);
    // An edited reply counts as the person's own words, so an agent proposes one through PUT.
    if (input.action === "edit" && principal(c).actorType !== "user")
      throw new AppError("forbidden", "Only the person can write their own reply here.");
    // A yes writes to Tasks, which Mail access alone never allows.
    if (["accept", "reopen"].includes(input.action) && principal(c).actorType !== "user")
      throw new AppError("forbidden", "Only the person can say yes to this offer.");
    return c.json({
      decision: await service.change(principal(c).userId, id(c), input, mutationContext(c)),
    });
  });
  app.post(`${path}/decisions/:id/send`, requireHuman, async (c) =>
    c.json({
      decision: await service.send(
        principal(c).userId,
        id(c),
        await parseBody(c, sendManagedMailDecisionSchema),
        (input) => mail.sendDraft(principal(c).userId, input, mutationContext(c)),
      ),
    }),
  );
  app.delete(`${path}/preferences/:id`, change, async (c) =>
    c.json({
      profile: await service.removePreference(
        principal(c).userId,
        c.req.param("id"),
        mutationContext(c),
      ),
    }),
  );
  app.post(`${path}/suggestions/:id/adopt`, change, async (c) =>
    c.json({
      profile: await service.adopt(principal(c).userId, c.req.param("id"), mutationContext(c)),
    }),
  );
}
