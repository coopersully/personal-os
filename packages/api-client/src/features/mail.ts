import type {
  ActivateMailRuleInput,
  AnswerMailLearningInput,
  AttentionItem,
  BulkUpdateMailInput,
  BulkUpdateMailResult,
  ChangeMailView,
  CreateMailDraftInput,
  CreateMailRuleInput,
  MailBrief,
  Mailbox,
  MailDraft,
  MailGlance,
  MailHandledKind,
  MailLearning,
  MailListQuery,
  MailMessage,
  MailNavigationCounts,
  MailRecap,
  MailRule,
  MailRulePreview,
  MailRuleSummary,
  MailScreenedSender,
  MailSenderDecision,
  MailSenderScreening,
  MailSetupContext,
  MailSummaryCursor,
  MailSummaryQuery,
  MailThread,
  MailThreadSummary,
  MailWaitingSenders,
  PreviewMailRuleInput,
  ReconcileMailDraftInput,
  SavedMailViews,
  SendMailDraftInput,
  SummarizeMail,
  UpdateMailDraftInput,
  UpdateMailRuleInput,
  UpdateMailThreadInput,
  UpsertMailAttentionItemInput,
} from "@personal-os/domain";

export type MailAttachmentContent = {
  filename: string;
  contentType: string;
  data: string;
  size: number;
};

export type MailApiClient = {
  getSavedMailViews(): Promise<SavedMailViews>;
  changeMailView(input: ChangeMailView): Promise<SavedMailViews>;
  getMailNavigationCounts(accountIds?: string[]): Promise<MailNavigationCounts>;
  /** Counts behind the inbox status line, computed by plain rules. */
  getMailRuleSummary(): Promise<MailRuleSummary>;
  /** Marks a conversation as needing nothing until its next message, or puts it back. */
  clearMailThread(id: string, cleared: boolean, through?: string): Promise<{ cleared: boolean }>;
  /** The summary, event and likely next step of a conversation's newest message. */
  getMailBrief(id: string): Promise<MailBrief>;
  /** Saves an agent's summary of a conversation's newest message. */
  summarizeMail(id: string, input: SummarizeMail): Promise<{ messageId: string; summary: string }>;
  /** Keeps a conversation out of the plain rules, or lets them file it again. */
  keepMailInInbox(id: string, kept: boolean): Promise<{ kept: boolean }>;
  /** What was handled without the person since local midnight, each with its Undo key. */
  /** The widget and voice glance; `accountIds` narrows it to those Mail accounts. */
  getMailGlance(accountIds?: string[]): Promise<MailGlance>;
  getMailRecap(): Promise<MailRecap>;
  undoMailRecapItem(
    kind: MailHandledKind,
    id: string,
  ): Promise<{ id: string; kind: MailHandledKind; undone: true }>;
  /** The newest new sender waiting for the yes/no card, and how many are waiting. */
  getMailLearning(): Promise<MailLearning>;
  /** Accepts or declines a suggestion, removes a habit or rule, or (restore) undoes an answer. */
  answerMailLearning(input: AnswerMailLearningInput): Promise<MailLearning>;
  getMailSenderScreening(): Promise<MailSenderScreening>;
  listScreenedMailSenders(): Promise<MailScreenedSender[]>;
  /** Every new sender the card is waiting on, newest first. */
  listWaitingMailSenders(query?: {
    cursor?: string | undefined;
    limit?: number | undefined;
  }): Promise<MailWaitingSenders>;
  /** Several card answers applied together or not at all. */
  screenMailSenders(
    items: Array<{ address: string; decision: MailSenderDecision | null }>,
  ): Promise<{ items: Array<{ address: string; decision: MailSenderDecision | null }> }>;
  /** Lets a sender in, screens them out, or (null) clears the answer. */
  screenMailSender(
    address: string,
    decision: MailSenderDecision | null,
  ): Promise<{ address: string; decision: MailSenderDecision | null }>;
  downloadMailAttachment(
    messageId: string,
    attachmentId: string,
    signal?: AbortSignal,
  ): Promise<MailAttachmentContent>;
  declineMailRule(id: string, expectedVersion: number): Promise<MailRule>;
  activateMailRule(
    id: string,
    input: ActivateMailRuleInput,
  ): Promise<{ preview: MailRulePreview; rule: MailRule }>;
  bulkUpdateMail(input: BulkUpdateMailInput): Promise<BulkUpdateMailResult>;
  createMailDraft(input: CreateMailDraftInput): Promise<MailDraft>;
  createMailRule(input: CreateMailRuleInput): Promise<MailRule>;
  deleteMailDraft(id: string, expectedUpdatedAt: string): Promise<void>;
  getMailThread(id: string): Promise<MailThread>;
  listMailMessages(threadId: string, format?: "rich"): Promise<MailMessage[]>;
  listMailDrafts(): Promise<MailDraft[]>;
  listMailRules(): Promise<MailRule[]>;
  getMailSetupContext(): Promise<MailSetupContext>;
  listMailboxes(): Promise<Mailbox[]>;
  /** Body-free list rows; the only Mail thread read a client may cache. */
  listMailThreadSummaries(query?: Partial<MailSummaryQuery>): Promise<MailThreadSummary[]>;
  /** A full page continues after its last row: pass that row's receivedAt and id. */
  listMailThreads(query?: Partial<MailListQuery> & MailSummaryCursor): Promise<MailThread[]>;
  snoozeMailThread(id: string, until: string): Promise<void>;
  /** Ends a snooze; a conversation that is not snoozed is left as it is. */
  unsnoozeMailThread(id: string): Promise<void>;
  previewMailRule(input: PreviewMailRuleInput): Promise<MailRulePreview>;
  previewSavedMailRule(id: string): Promise<MailRulePreview>;
  reconcileMailDraft(id: string, input: ReconcileMailDraftInput): Promise<MailDraft>;
  sendMailDraft(input: SendMailDraftInput): Promise<void>;
  updateMailDraft(id: string, input: UpdateMailDraftInput): Promise<MailDraft>;
  updateMailRule(id: string, input: UpdateMailRuleInput): Promise<MailRule>;
  updateMailThread(id: string, input: UpdateMailThreadInput): Promise<MailThread>;
  upsertMailAttentionItem(
    threadId: string,
    input: UpsertMailAttentionItemInput,
  ): Promise<AttentionItem>;
};

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

/** Typed Mail API surface shared by the web app, MCP server, and consumers. */
export function createMailApiClient(
  request: Request,
  toQuery: (query: object) => string,
): MailApiClient {
  function list<T>(path: string, query: Partial<MailSummaryQuery>) {
    // Preserve the existing wire types for booleans, account IDs and cursors
    // while keeping search terms out of browser, proxy and server URLs.
    if (query.query)
      return request<{ threads: T[] }>(path, {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new URLSearchParams(toQuery(query)))),
      });
    return request<{ threads: T[] }>(`${path}?${toQuery(query)}`);
  }
  return {
    getSavedMailViews: () => request<SavedMailViews>("/v1/mail/managed/views"),
    changeMailView: (input) =>
      request<SavedMailViews>("/v1/mail/managed/views", {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    async getMailNavigationCounts(accountIds) {
      const result = await request<{ counts: MailNavigationCounts }>(
        `/v1/mail/counts?${toQuery(accountIds?.length ? { accountIds: accountIds.join(",") } : {})}`,
      );
      return result.counts;
    },
    async downloadMailAttachment(messageId, attachmentId, signal) {
      const result = await request<{ attachment: MailAttachmentContent }>(
        `/v1/mail/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
        signal ? { signal } : {},
      );
      return result.attachment;
    },
    async declineMailRule(id, expectedVersion) {
      return (
        await request<{ rule: MailRule }>(`/v1/mail/rules/${encodeURIComponent(id)}/decline`, {
          method: "POST",
          body: JSON.stringify({ expectedVersion }),
        })
      ).rule;
    },
    async activateMailRule(id, input) {
      return request<{ preview: MailRulePreview; rule: MailRule }>(
        `/v1/mail/rules/${id}/activate`,
        { body: JSON.stringify(input), method: "POST" },
      );
    },
    async bulkUpdateMail(input) {
      const response = await request<{ result: BulkUpdateMailResult }>("/v1/mail/threads/bulk", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.result;
    },
    async createMailDraft(input) {
      const response = await request<{ draft: MailDraft }>("/v1/mail/drafts", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.draft;
    },
    async createMailRule(input) {
      const response = await request<{ rule: MailRule }>("/v1/mail/rules", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.rule;
    },
    async deleteMailDraft(id, expectedUpdatedAt) {
      const query = new URLSearchParams({ expectedUpdatedAt });
      await request<void>(`/v1/mail/drafts/${encodeURIComponent(id)}?${query}`, {
        method: "DELETE",
      });
    },
    async getMailThread(id) {
      const response = await request<{ thread: MailThread }>(
        `/v1/mail/threads/${encodeURIComponent(id)}`,
      );
      return response.thread;
    },
    async getMailSetupContext() {
      const response = await request<{ setup: MailSetupContext }>("/v1/mail/setup-context");
      return response.setup;
    },
    async listMailMessages(threadId, format) {
      const response = await request<{ messages: MailMessage[] }>(
        `/v1/mail/threads/${encodeURIComponent(threadId)}/messages${format === "rich" ? "?format=rich" : ""}`,
      );
      return response.messages;
    },
    async listMailboxes() {
      const response = await request<{ mailboxes: Mailbox[] }>("/v1/mailboxes");
      return response.mailboxes;
    },
    async listMailDrafts() {
      const response = await request<{ drafts: MailDraft[] }>("/v1/mail/drafts");
      return response.drafts;
    },
    async listMailRules() {
      const response = await request<{ rules: MailRule[] }>("/v1/mail/rules");
      return response.rules;
    },
    async previewMailRule(input) {
      const response = await request<{ preview: MailRulePreview }>("/v1/mail/rules/preview", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.preview;
    },
    async previewSavedMailRule(id) {
      const response = await request<{ preview: MailRulePreview }>(`/v1/mail/rules/${id}/preview`);
      return response.preview;
    },
    async reconcileMailDraft(id, input) {
      const response = await request<{ draft: MailDraft }>(`/v1/mail/drafts/${id}/reconcile`, {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.draft;
    },
    async sendMailDraft(input) {
      await request<void>("/v1/mail/send", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async getMailRuleSummary() {
      const response = await request<{ summary: MailRuleSummary }>("/v1/mail/inbox-summary");
      return response.summary;
    },
    async getMailGlance(accountIds) {
      const query = accountIds?.length
        ? `?${new URLSearchParams({ accountIds: accountIds.join(",") })}`
        : "";
      const response = await request<{ glance: MailGlance }>(`/v1/mail/glance${query}`);
      return response.glance;
    },
    async getMailRecap() {
      const response = await request<{ recap: MailRecap }>("/v1/mail/recap");
      return response.recap;
    },
    async undoMailRecapItem(kind, id) {
      const response = await request<{
        result: { id: string; kind: MailHandledKind; undone: true };
      }>("/v1/mail/recap/undo", { body: JSON.stringify({ id, kind }), method: "POST" });
      return response.result;
    },
    async getMailLearning() {
      const response = await request<{ learning: MailLearning }>("/v1/mail/learning");
      return response.learning;
    },
    async answerMailLearning(input) {
      const response = await request<{ learning: MailLearning }>("/v1/mail/learning/answer", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.learning;
    },
    async getMailSenderScreening() {
      const response = await request<{ screening: MailSenderScreening }>(
        "/v1/mail/senders/screening",
      );
      return response.screening;
    },
    async listScreenedMailSenders() {
      const response = await request<{ senders: MailScreenedSender[] }>(
        "/v1/mail/senders/screened",
      );
      return response.senders;
    },
    async listWaitingMailSenders(query = {}) {
      const search = new URLSearchParams();
      if (query.cursor) search.set("cursor", query.cursor);
      if (query.limit !== undefined) search.set("limit", String(query.limit));
      const suffix = search.toString() ? `?${search}` : "";
      return request<MailWaitingSenders>(`/v1/mail/senders/waiting${suffix}`);
    },
    async screenMailSenders(items) {
      const response = await request<{
        result: { items: Array<{ address: string; decision: MailSenderDecision | null }> };
      }>("/v1/mail/senders/screen-batch", {
        body: JSON.stringify({ items }),
        method: "PUT",
      });
      return response.result;
    },
    async screenMailSender(address, decision) {
      const response = await request<{
        result: { address: string; decision: MailSenderDecision | null };
      }>("/v1/mail/senders/screen", {
        body: JSON.stringify({ address, decision }),
        method: "PUT",
      });
      return response.result;
    },
    async clearMailThread(id, cleared, through) {
      const response = await request<{ result: { cleared: boolean } }>(
        `/v1/mail/threads/${encodeURIComponent(id)}/clear`,
        { body: JSON.stringify({ cleared, ...(through && { through }) }), method: "POST" },
      );
      return response.result;
    },
    async getMailBrief(id) {
      const response = await request<{ brief: MailBrief }>(
        `/v1/mail/threads/${encodeURIComponent(id)}/brief`,
      );
      return response.brief;
    },
    async summarizeMail(id, input) {
      const response = await request<{ result: { messageId: string; summary: string } }>(
        `/v1/mail/threads/${encodeURIComponent(id)}/summary`,
        { body: JSON.stringify(input), method: "PUT" },
      );
      return response.result;
    },
    async keepMailInInbox(id, kept) {
      const response = await request<{ result: { kept: boolean } }>(
        `/v1/mail/threads/${encodeURIComponent(id)}/keep-in-inbox`,
        { body: JSON.stringify({ kept }), method: "POST" },
      );
      return response.result;
    },
    async listMailThreadSummaries(query = {}) {
      return (await list<MailThreadSummary>("/v1/mail/thread-summaries", query)).threads;
    },
    async listMailThreads(query = {}) {
      return (await list<MailThread>("/v1/mail/threads", query)).threads;
    },
    async updateMailThread(id, input) {
      const response = await request<{ thread: MailThread }>(`/v1/mail/threads/${id}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return response.thread;
    },
    async updateMailDraft(id, input) {
      const response = await request<{ draft: MailDraft }>(`/v1/mail/drafts/${id}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return response.draft;
    },
    async updateMailRule(id, input) {
      const response = await request<{ rule: MailRule }>(`/v1/mail/rules/${id}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return response.rule;
    },
    async upsertMailAttentionItem(threadId, input) {
      const response = await request<{ item: AttentionItem }>(
        `/v1/mail/threads/${threadId}/attention`,
        { body: JSON.stringify(input), method: "PUT" },
      );
      return response.item;
    },
    async snoozeMailThread(id, until) {
      await request<void>(`/v1/mail/threads/${id}/snooze`, {
        body: JSON.stringify({ until }),
        method: "POST",
      });
    },
    async unsnoozeMailThread(id) {
      await request<void>(`/v1/mail/threads/${encodeURIComponent(id)}/snooze`, {
        method: "DELETE",
      });
    },
  };
}
