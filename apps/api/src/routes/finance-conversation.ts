import {
  financeConversationAcknowledgmentInputSchema,
  financeConversationAgentCardInputSchema,
  financeConversationHistoryQuerySchema,
  financeConversationProofOperationSchema,
  financeConversationRenderedInputSchema,
  financeConversationReplyInputSchema,
  financeConversationSendInputSchema,
  idSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { createFinanceConversationService } from "../finance/conversation-persistence.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

const batchQuerySchema = z
  .object({
    cursor: z.string().min(1).max(2000).default("0"),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

/** Leaf adapter only. Authentication/composition remains in the existing API root. */
export function registerFinanceConversationRoutes({
  app,
  conversation,
}: {
  app: Hono<AppEnv>;
  conversation: ReturnType<typeof createFinanceConversationService>;
}) {
  const root = "/v1/finances/conversation";
  app.use(`${root}/*`, async (context, next) => {
    context.header("cache-control", "no-store");
    await next();
  });
  app.get(`${root}/agent/messages`, requireScope("finances:read"), async (c) =>
    c.json(
      await conversation.getAgentHistory(
        { principal: c.get("principal"), requestId: c.get("requestId") },
        c.req.query(),
      ),
    ),
  );
  app.post(
    `${root}/agent/cards`,
    requireScope("finances:read"),
    requireScope("finances:write"),
    requireScope("finances:maintain"),
    async (c) =>
      c.json(
        {
          message: await conversation.publishAgentCard(
            { principal: c.get("principal"), requestId: c.get("requestId") },
            await parseBody(c, financeConversationAgentCardInputSchema),
          ),
        },
        201,
      ),
  );
  app.post(
    `${root}/hosts/:scheduleId/turns`,
    requireScope("finances:maintain"),
    async (context) => {
      await parseBody(context, z.object({}).strict());
      return context.json(
        await conversation.beginTurn(
          context.get("principal"),
          idSchema.parse(context.req.param("scheduleId")),
        ),
      );
    },
  );
  app.post(
    `${root}/turns/:turnId/acknowledgments`,
    requireScope("finances:maintain"),
    async (context) => {
      const input = await parseBody(context, financeConversationAcknowledgmentInputSchema);
      return context.json(
        await conversation.acknowledgeTurn(
          context.get("principal"),
          idSchema.parse(context.req.param("turnId")),
          input.messageIds,
        ),
      );
    },
  );
  app.post(`${root}/turns/:turnId/replies`, requireScope("finances:maintain"), async (context) => {
    const input = await parseBody(context, financeConversationReplyInputSchema);
    return context.json(
      {
        message: await conversation.replyToTurn(
          context.get("principal"),
          idSchema.parse(context.req.param("turnId")),
          input,
        ),
      },
      201,
    );
  });
  app.get(`${root}/readiness`, requireScope("finances:read"), requireHuman, async (context) =>
    context.json({ readiness: await conversation.getReadiness(context.get("principal").userId) }),
  );
  app.get(
    `${root}/hosts/:scheduleId/readiness`,
    requireScope("finances:read"),
    requireHuman,
    async (context) =>
      context.json({
        readiness: await conversation.getHostReadiness(
          context.get("principal").userId,
          idSchema.parse(context.req.param("scheduleId")),
        ),
      }),
  );
  app.get(`${root}/receipts/:key`, requireScope("finances:read"), requireHuman, async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({
      message: await conversation.messageReceipt(
        context.get("principal").userId,
        idSchema.parse(context.req.param("key")),
      ),
    });
  });
  // Only the human owner can read live conversation history. Agents page a saved run batch.
  app.get(`${root}/messages`, requireScope("finances:read"), requireHuman, async (context) => {
    const query = financeConversationHistoryQuerySchema.parse(context.req.query());
    return context.json(
      await conversation.history(
        context.get("principal").userId,
        query.after,
        query.limit,
        query.before !== undefined || query.latest ? { before: query.before } : undefined,
      ),
    );
  });
  app.get(
    `${root}/messages/:messageId/context`,
    requireScope("finances:read"),
    requireHuman,
    async (context) => {
      // Missing and foreign IDs have the same owner-scoped not-found response.
      z.object({}).strict().parse(context.req.query());
      return context.json(
        await conversation.messageContext(
          context.get("principal").userId,
          idSchema.parse(context.req.param("messageId")),
        ),
      );
    },
  );
  app.post(`${root}/messages`, requireScope("finances:write"), requireHuman, async (context) =>
    context.json(
      {
        message: await conversation.send(
          context.get("principal"),
          await parseBody(context, financeConversationSendInputSchema),
        ),
      },
      201,
    ),
  );
  app.post(`${root}/rendered`, requireScope("finances:write"), requireHuman, async (context) => {
    const input = await parseBody(context, financeConversationRenderedInputSchema);
    return context.json(
      await conversation.markRendered(context.get("principal"), input.throughSequence),
    );
  });
  app.get(`${root}/batches/:runId`, requireScope("finances:maintain"), async (context) => {
    const query = batchQuerySchema.parse(context.req.query());
    return context.json(
      await conversation.pageBatch(
        context.get("principal"),
        idSchema.parse(context.req.param("runId")),
        query.cursor,
        query.limit,
      ),
    );
  });
  app.post(
    `${root}/batches/:runId/acknowledgments`,
    requireScope("finances:maintain"),
    async (context) => {
      const input = await parseBody(context, financeConversationAcknowledgmentInputSchema);
      return context.json(
        await conversation.acknowledgeBatch(
          context.get("principal"),
          idSchema.parse(context.req.param("runId")),
          input.messageIds,
        ),
      );
    },
  );
  app.post(`${root}/batches/:runId/replies`, requireScope("finances:maintain"), async (context) => {
    const input = await parseBody(context, financeConversationReplyInputSchema);
    return context.json(
      {
        message: await conversation.reply(context.get("principal"), {
          ...input,
          runId: idSchema.parse(context.req.param("runId")),
        }),
      },
      201,
    );
  });
  app.post(
    `${root}/hosts/:scheduleId/challenges`,
    requireScope("finances:write"),
    requireHuman,
    async (context) =>
      context.json(
        {
          challenge: await conversation.issueChallenge(
            context.get("principal"),
            idSchema.parse(context.req.param("scheduleId")),
          ),
        },
        201,
      ),
  );
  app.post(
    `${root}/challenges/:challengeId/exchange`,
    requireScope("finances:maintain"),
    async (context) =>
      context.json(
        await conversation.advanceChallenge(
          context.get("principal"),
          idSchema.parse(context.req.param("challengeId")),
          await parseBody(context, financeConversationProofOperationSchema),
        ),
      ),
  );
}
