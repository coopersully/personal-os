import type { Database } from "@personal-os/database";
import {
  activateMailRuleInputSchema,
  answerMailLearningInputSchema,
  bulkUpdateMailInputSchema,
  clearMailThreadSchema,
  createMailDraftInputSchema,
  createMailRuleInputSchema,
  deleteMailDraftQuerySchema,
  keepMailInInboxSchema,
  listMailWaitingSendersQuerySchema,
  mailDraftListQuerySchema,
  mailGlanceQuerySchema,
  mailListQuerySchema,
  mailSnoozeInputSchema,
  mailSummaryQuerySchema,
  mailThreadSummarySchema,
  previewMailRuleInputSchema,
  reconcileMailDraftInputSchema,
  screenMailSenderInputSchema,
  screenMailSendersInputSchema,
  sendMailDraftInputSchema,
  summarizeMailSchema,
  undoMailRecapItemInputSchema,
  updateMailDraftInputSchema,
  updateMailRuleInputSchema,
  updateMailThreadInputSchema,
  upsertMailAttentionItemInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createMailService } from "../mail/service.js";
import { attachmentReadBudget } from "../read-budget.js";
import type { AppEnv, Principal } from "../types.js";
import { requireWorkspaceExecutionRoute } from "../workspace-execution.js";
import { registerManagedMailRoutes } from "./mail-managed.js";
import { parseBody, personOrDirectedAgent, requireFeatureAccess, requireScope } from "./support.js";

type MutationContext = { principal: Principal; requestId: string };

type MailRouteOptions = {
  app: Hono<AppEnv>;
  db?: Database;
  mail: ReturnType<typeof createMailService>;
  mutationContext: (context: Context<AppEnv>) => MutationContext;
};

/** Register the Mail-owned HTTP surface. */
export function registerMailRoutes({ app, db, mail, mutationContext }: MailRouteOptions) {
  app.use("/v1/mailboxes", requireScope("mail:read"));
  const mailReadAccess = requireScope("mail:read");
  const mailFeatureAccess = requireFeatureAccess("mail");
  // The two list POSTs carry sensitive search terms in JSON. They share the
  // read-only handlers and authorization of the legacy GET routes.
  const readPosts = new Set([
    "/v1/mail/rules/preview",
    "/v1/mail/thread-summaries",
    "/v1/mail/threads",
  ]);
  app.use("/v1/mail/*", (context, next) =>
    context.req.method === "POST" && readPosts.has(context.req.path)
      ? mailReadAccess(context, next)
      : mailFeatureAccess(context, next),
  );
  registerManagedMailRoutes(app, mail.managed, mail, mutationContext);
  app.use("/v1/mail/rules/:id/activate", requireWorkspaceExecutionRoute(db, "mail"));
  app.use("/v1/mail/send", requireWorkspaceExecutionRoute(db, "mail"));
  app.use("/v1/mail/drafts/:id/reconcile", requireWorkspaceExecutionRoute(db, "mail"));
  app.get("/v1/mailboxes", async (context) =>
    context.json({ mailboxes: await mail.listMailboxes(context.get("principal").userId) }),
  );
  app.get("/v1/mail/setup-context", async (context) =>
    context.json({ setup: await mail.listSetupContext(context.get("principal").userId) }),
  );
  app.get("/v1/mail/drafts", async (context) =>
    context.json({
      drafts: await mail.listDrafts(
        context.get("principal").userId,
        mailDraftListQuerySchema.parse(context.req.query()),
      ),
    }),
  );
  app.post("/v1/mail/drafts", async (context) =>
    context.json(
      {
        draft: await mail.createDraft(
          context.get("principal").userId,
          await parseBody(context, createMailDraftInputSchema),
          context.get("principal"),
        ),
      },
      201,
    ),
  );
  app.patch("/v1/mail/drafts/:id", async (context) =>
    context.json({
      draft: await mail.updateDraft(
        context.get("principal").userId,
        context.req.param("id"),
        await parseBody(context, updateMailDraftInputSchema),
      ),
    }),
  );
  app.delete("/v1/mail/drafts/:id", async (context) => {
    const { expectedUpdatedAt } = deleteMailDraftQuerySchema.parse(context.req.query());
    await mail.deleteDraft(
      context.get("principal").userId,
      context.req.param("id"),
      expectedUpdatedAt,
    );
    return context.body(null, 204);
  });
  app.post("/v1/mail/send", async (context) => {
    await mail.sendDraft(
      context.get("principal").userId,
      await parseBody(context, sendMailDraftInputSchema),
      mutationContext(context),
    );
    return context.body(null, 204);
  });
  app.post("/v1/mail/drafts/:id/reconcile", async (context) =>
    context.json({
      draft: await mail.reconcileDraft(
        context.get("principal").userId,
        context.req.param("id"),
        (await parseBody(context, reconcileMailDraftInputSchema)).outcome,
        mutationContext(context),
      ),
    }),
  );
  app.get("/v1/mail/rules", async (context) =>
    context.json({ rules: await mail.listRules(context.get("principal").userId) }),
  );
  app.post("/v1/mail/rules", async (context) =>
    context.json(
      {
        rule: await mail.createRule(
          await parseBody(context, createMailRuleInputSchema),
          mutationContext(context),
        ),
      },
      201,
    ),
  );
  app.post("/v1/mail/rules/preview", async (context) =>
    context.json({
      preview: await mail.previewRule(
        context.get("principal").userId,
        await parseBody(context, previewMailRuleInputSchema),
      ),
    }),
  );
  app.get("/v1/mail/rules/:id/preview", async (context) =>
    context.json({
      preview: await mail.previewSavedRule(
        context.get("principal").userId,
        context.req.param("id"),
      ),
    }),
  );
  app.post("/v1/mail/rules/:id/decline", personOrDirectedAgent("mail:write"), async (context) => {
    const { expectedVersion } = await parseBody(
      context,
      activateMailRuleInputSchema.pick({ expectedVersion: true }),
    );
    return context.json({
      rule: await mail.declineRule(
        context.req.param("id"),
        expectedVersion,
        mutationContext(context),
      ),
    });
  });
  app.post("/v1/mail/rules/:id/activate", async (context) =>
    context.json(
      await mail.activateRule(
        context.req.param("id"),
        await parseBody(context, activateMailRuleInputSchema),
        mutationContext(context),
      ),
    ),
  );
  app.patch("/v1/mail/rules/:id", async (context) =>
    context.json({
      rule: await mail.updateRule(
        context.req.param("id"),
        await parseBody(context, updateMailRuleInputSchema),
        mutationContext(context),
      ),
    }),
  );
  app.post("/v1/mail/threads/bulk", async (context) =>
    context.json({
      result: await mail.bulkUpdateThreads(
        await parseBody(context, bulkUpdateMailInputSchema),
        mutationContext(context),
      ),
    }),
  );
  app.get("/v1/mail/counts", requireScope("mail:read"), async (context) =>
    context.json({
      counts: await mail.navigationCounts(
        context.get("principal").userId,
        mailListQuerySchema.parse(context.req.query()).accountIds,
      ),
    }),
  );
  for (const path of ["/v1/mail/thread-summaries", "/v1/mail/threads"] as const) {
    app.on(["GET", "POST"], path, mailReadAccess, async (context) => {
      context.header("Cache-Control", "no-store");
      const { beforeId, beforeReceivedAt, ...query } =
        context.req.method === "POST"
          ? await parseBody(context, mailSummaryQuerySchema)
          : mailSummaryQuerySchema.parse(context.req.query());
      const threads = await mail.listThreads(context.get("principal").userId, query, {
        beforeId,
        beforeReceivedAt,
      });
      // Only the full route can include body text, recipients and provider IDs.
      return context.json({
        threads:
          path === "/v1/mail/thread-summaries"
            ? threads.map((thread) => mailThreadSummarySchema.parse(thread))
            : threads,
      });
    });
  }
  app.get(
    "/v1/mail/messages/:id/attachments/:attachmentId",
    requireScope("mail:read"),
    async (context) => {
      context.header("Cache-Control", "no-store");
      return attachmentReadBudget(context.get("principal").userId, async () =>
        context.json({
          attachment: await mail.downloadAttachment(
            context.get("principal").userId,
            context.req.param("id"),
            context.req.param("attachmentId"),
            context.req.raw.signal,
          ),
        }),
      );
    },
  );
  app.get("/v1/mail/threads/:id/messages", async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({
      messages: await mail.listMessages(
        context.get("principal").userId,
        context.req.param("id"),
        context.req.query("format") === "rich",
        context.get("principal").actorType === "agent",
      ),
    });
  });
  app.get("/v1/mail/threads/:id", async (context) =>
    context.json({
      thread: await mail.getThread(context.get("principal").userId, context.req.param("id")),
    }),
  );
  app.patch("/v1/mail/threads/:id", async (context) =>
    context.json({
      thread: await mail.updateThread(
        context.get("principal").userId,
        context.req.param("id"),
        await parseBody(context, updateMailThreadInputSchema),
        context.get("principal"),
        context.get("requestId"),
      ),
    }),
  );
  app.post("/v1/mail/threads/:id/snooze", async (context) => {
    const input = await parseBody(context, mailSnoozeInputSchema);
    await mail.snoozeThread(
      context.get("principal").userId,
      context.req.param("id"),
      new Date(input.until),
      context.get("principal"),
    );
    return context.body(null, 204);
  });
  app.get("/v1/mail/recap", requireScope("mail:read"), async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({ recap: await mail.recap(context.get("principal").userId) });
  });
  app.post("/v1/mail/recap/undo", async (context) =>
    context.json({
      result: await mail.undoRecapItem(
        context.get("principal").userId,
        await parseBody(context, undoMailRecapItemInputSchema),
        mutationContext(context),
      ),
    }),
  );
  app.get("/v1/mail/inbox-summary", requireScope("mail:read"), async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({ summary: await mail.ruleSummary(context.get("principal").userId) });
  });
  app.get("/v1/mail/glance", requireScope("mail:read"), async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({
      glance: await mail.glance(
        context.get("principal").userId,
        mailGlanceQuerySchema.parse(context.req.query()),
      ),
    });
  });
  app.get("/v1/mail/learning", requireScope("mail:read"), async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({ learning: await mail.learning.state(context.get("principal").userId) });
  });
  app.post("/v1/mail/learning/answer", requireScope("mail:write"), async (context) =>
    context.json({
      learning: await mail.learning.answer(
        context.get("principal").userId,
        await parseBody(context, answerMailLearningInputSchema),
      ),
    }),
  );
  app.get("/v1/mail/senders/screening", requireScope("mail:read"), async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({ screening: await mail.senderScreening(context.get("principal").userId) });
  });
  app.get("/v1/mail/senders/waiting", requireScope("mail:read"), async (context) => {
    context.header("Cache-Control", "no-store");
    return context.json(
      await mail.waitingSenders(
        context.get("principal").userId,
        listMailWaitingSendersQuerySchema.parse(context.req.query()),
      ),
    );
  });
  app.get("/v1/mail/senders/screened", requireScope("mail:read"), async (context) =>
    context.json({ senders: await mail.screenedSenders(context.get("principal").userId) }),
  );
  app.put("/v1/mail/senders/screen-batch", async (context) =>
    context.json({
      result: await mail.screenSenders(
        mutationContext(context),
        await parseBody(context, screenMailSendersInputSchema),
      ),
    }),
  );
  app.put("/v1/mail/senders/screen", async (context) =>
    context.json({
      result: await mail.screenSender(
        mutationContext(context),
        await parseBody(context, screenMailSenderInputSchema),
      ),
    }),
  );
  app.post("/v1/mail/threads/:id/keep-in-inbox", async (context) =>
    context.json({
      result: await mail.keepInInbox(
        context.get("principal").userId,
        context.req.param("id"),
        await parseBody(context, keepMailInInboxSchema),
      ),
    }),
  );
  app.post("/v1/mail/threads/:id/clear", async (context) =>
    context.json({
      result: await mail.clearThread(
        context.get("principal").userId,
        context.req.param("id"),
        await parseBody(context, clearMailThreadSchema),
      ),
    }),
  );
  app.get("/v1/mail/threads/:id/brief", async (context) => {
    context.header("Cache-Control", "no-store");
    const principal = context.get("principal");
    return context.json({
      brief: await mail.brief.getBrief(principal.userId, context.req.param("id"), {
        calendar: principal.scopes.has("calendar:read"),
        signal: context.req.raw.signal,
      }),
    });
  });
  app.put("/v1/mail/threads/:id/summary", async (context) =>
    context.json({
      result: await mail.brief.summarize(
        context.get("principal").userId,
        context.req.param("id"),
        await parseBody(context, summarizeMailSchema),
      ),
    }),
  );
  app.delete("/v1/mail/threads/:id/snooze", async (context) => {
    await mail.unsnoozeThread(context.get("principal").userId, context.req.param("id"));
    return context.body(null, 204);
  });
  app.put("/v1/mail/threads/:id/attention", async (context) =>
    context.json({
      item: await mail.upsertAttentionItem(
        context.req.param("id"),
        await parseBody(context, upsertMailAttentionItemInputSchema),
        mutationContext(context),
      ),
    }),
  );
}
