import {
  changeMailViewSchema,
  createManagedMailListSchema,
  idSchema,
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
import type { createManagedMailService } from "../mail-managed-service.js";
import type { createMailService } from "../mail-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, parseOptionalBody, requireHuman, requireScope } from "./support.js";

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
  app.get(`${path}/views`, requireHuman, requireScope("mail:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await service.views(principal(c).userId));
  });
  app.patch(
    `${path}/views`,
    requireHuman,
    requireScope("mail:read"),
    requireScope("mail:write"),
    async (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(
        await service.updateViews(principal(c).userId, await parseBody(c, changeMailViewSchema)),
      );
    },
  );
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
  app.patch(`${path}/profile`, requireHuman, async (c) => {
    const userId = principal(c).userId;
    const input = await parseBody(c, updateManagedMailProfileSchema);
    const profile = await service.updateProfile(userId, input);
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
  app.delete(`${path}/lists/:id`, requireHuman, async (c) => {
    await service.deleteList(principal(c).userId, id(c));
    return c.body(null, 204);
  });
  app.patch(`${path}/lists/:id/read`, requireHuman, async (c) => {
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
  app.patch(`${path}/decisions/:id`, requireHuman, async (c) =>
    c.json({
      decision: await service.change(
        principal(c).userId,
        id(c),
        await parseBody(c, updateManagedMailDecisionSchema),
      ),
    }),
  );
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
  app.delete(`${path}/preferences/:id`, requireHuman, async (c) =>
    c.json({ profile: await service.removePreference(principal(c).userId, c.req.param("id")) }),
  );
  app.post(`${path}/suggestions/:id/adopt`, requireHuman, async (c) =>
    c.json({ profile: await service.adopt(principal(c).userId, c.req.param("id")) }),
  );
}
