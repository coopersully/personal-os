import type {
  AnswerMailQuestionInput,
  AnswerMailQuestionsInput,
  AnswerMailQuestionsResult,
  CreateMailObligationInput,
  CreateMailStewardshipFeedbackInput,
  MailDisposition,
  MailMaintenanceDispatchResult,
  MailMaintenanceRequest,
  MailObligation,
  MailObligationPage,
  MailObligationState,
  MailQuestionPage,
  MailResponseBrief,
  MailReview,
  MailStatus,
  MailStewardshipFeedback,
  MailStewardshipQuestion,
  MailThreadStewardship,
  MaintenanceRun,
  PreviewMailResponseBriefInput,
  SetMailDispositionInput,
  UpdateMailObligationInput,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

/** Thin transport for Mail intents; sequencing and settlement remain server-owned. */
export function createMailStewardshipApiClient(request: Request) {
  return {
    async getMailStatus(): Promise<MailStatus> {
      const response = await request<{ status: MailStatus }>("/v1/mail/status");
      return response.status;
    },
    async maintainMail(input: MailMaintenanceRequest): Promise<MailMaintenanceDispatchResult> {
      return request<MailMaintenanceDispatchResult>("/v1/mail/maintenance", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async getMailMaintenanceRun(id: string): Promise<MaintenanceRun> {
      const response = await request<{ run: MaintenanceRun }>(`/v1/mail/maintenance/${id}`);
      return response.run;
    },
    /** Stored Mail questions in one status, oldest first; follow nextCursor to the end. */
    async listMailQuestions(
      input: {
        cursor?: string | undefined;
        limit?: number;
        status?: "open" | "answered" | "dismissed";
      } = {},
    ): Promise<MailQuestionPage> {
      const query = new URLSearchParams({ status: input.status ?? "open" });
      if (input.limit !== undefined) query.set("limit", String(input.limit));
      if (input.cursor) query.set("cursor", input.cursor);
      return request(`/v1/mail/questions?${query}`);
    },
    /** Mail obligations in the given states, oldest first; follow nextCursor to the end. */
    async listMailObligations(
      input: {
        cursor?: string | undefined;
        limit?: number;
        states?: MailObligationState[] | undefined;
      } = {},
    ): Promise<MailObligationPage> {
      const query = new URLSearchParams();
      if (input.states?.length) query.set("states", input.states.join(","));
      if (input.limit !== undefined) query.set("limit", String(input.limit));
      if (input.cursor) query.set("cursor", input.cursor);
      return request(`/v1/mail/obligations?${query}`);
    },
    async getMailReview(id: string): Promise<MailReview> {
      const response = await request<{ review: MailReview }>(`/v1/mail/reviews/${id}`);
      return response.review;
    },
    async getMailThreadStewardship(id: string): Promise<MailThreadStewardship> {
      const response = await request<{ stewardship: MailThreadStewardship }>(
        `/v1/mail/threads/${id}/stewardship`,
      );
      return response.stewardship;
    },
    async previewMailResponseBrief(
      threadId: string,
      input: PreviewMailResponseBriefInput,
    ): Promise<MailResponseBrief> {
      const response = await request<{ brief: MailResponseBrief }>(
        `/v1/mail/threads/${threadId}/response-brief/preview`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.brief;
    },
    async setMailDisposition(
      threadId: string,
      input: SetMailDispositionInput,
    ): Promise<MailDisposition> {
      const response = await request<{ disposition: MailDisposition }>(
        `/v1/mail/threads/${threadId}/disposition`,
        { body: JSON.stringify(input), method: "PUT" },
      );
      return response.disposition;
    },
    async createMailObligation(
      threadId: string,
      input: CreateMailObligationInput,
    ): Promise<MailObligation> {
      const response = await request<{ obligation: MailObligation }>(
        `/v1/mail/threads/${threadId}/obligations`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.obligation;
    },
    async updateMailObligation(
      id: string,
      input: UpdateMailObligationInput,
    ): Promise<MailObligation> {
      const response = await request<{ obligation: MailObligation }>(`/v1/mail/obligations/${id}`, {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return response.obligation;
    },
    async getMailQuestion(id: string): Promise<MailStewardshipQuestion> {
      const response = await request<{ question: MailStewardshipQuestion }>(
        `/v1/mail/questions/${id}`,
      );
      return response.question;
    },
    async answerMailQuestion(
      id: string,
      input: AnswerMailQuestionInput,
    ): Promise<MailStewardshipQuestion> {
      const response = await request<{ question: MailStewardshipQuestion }>(
        `/v1/mail/questions/${id}/answer`,
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.question;
    },
    /** Answers several questions at once; each one that changed meanwhile comes back skipped. */
    async answerMailQuestions(input: AnswerMailQuestionsInput): Promise<AnswerMailQuestionsResult> {
      return request<AnswerMailQuestionsResult>("/v1/mail/questions/answers", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },
    async createMailStewardshipFeedback(
      input: CreateMailStewardshipFeedbackInput,
    ): Promise<MailStewardshipFeedback> {
      const response = await request<{ feedback: MailStewardshipFeedback }>("/v1/mail/feedback", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.feedback;
    },
  };
}
