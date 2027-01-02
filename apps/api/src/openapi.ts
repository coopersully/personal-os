import {
  addCalendarEventFromMailResultSchema,
  addCalendarEventFromMailSchema,
  agentAccessChoiceSchema,
  agentAccountLinkSchema,
  agentAccountRegistrationSchema,
  agentAccountSchema,
  agentAccountUpdateSchema,
  answerCloudQuestionInputSchema,
  answerComputerQuestionSchema,
  answerFinancePaydaySchema,
  answerTasksAgentItemSchema,
  appearanceKindSchema,
  applyFinanceBudgetStartInputSchema,
  approveFinanceReviewBatchInputSchema,
  askAboutStaleTaskSchema,
  automationHostScheduleSchema,
  calendarAgentEventSchema,
  calendarConflictResultSchema,
  calendarHostScopes,
  changeCloudFilesInputSchema,
  changeFinancePaydaySchema,
  changeMailViewSchema,
  closeOutTaskSchema,
  computerReportSchema,
  confirmFinanceOpeningStatementInputSchema,
  connectCloudInputSchema,
  coordinatorChannelsSchema,
  coordinatorHostScopes,
  createCustomAutomationSchema,
  createHabitInputSchema,
  createManagedMailListSchema,
  deleteAccountInputSchema,
  executeFinanceReviewBatchInputSchema,
  financeAgentStepsSchema,
  financeAttentionSnapshotSchema,
  financeBalanceHistoryResponseSchema,
  financeBudgetRolloverResponseSchema,
  financeBudgetStartPolicySchema,
  financeBudgetStartPreviewSchema,
  financeConversationAgentCardInputSchema,
  financeConversationHistoryPageSchema,
  financeConversationMessageSchema,
  financeDecisionDeclineSchema,
  financeEvidenceRefreshSchema,
  financeGlanceNeedsYouSchema,
  financeGlanceResponseSchema,
  financeMaintenanceInputSchema,
  financeMaintenancePayloadSchema,
  financeMonthCloseReceiptSchema,
  financeMonthCloseSchema,
  financeMonthsResponseSchema,
  financeOpeningPositionSchema,
  financeOpeningStatementSchema,
  financePaydayResponseSchema,
  financePersonFactsSchema,
  financeReviewBacklogAssessmentSchema,
  financeReviewBacklogPageSchema,
  financeReviewBatchContinuationSchema,
  financeReviewBatchRunSchema,
  financeReviewBatchUndoSchema,
  financeStatedDecisionsResultSchema,
  financeStatedDecisionUndoSchema,
  financeToolResultSchema,
  finishAgentRunSchema,
  finishAgentSetupSchema,
  finishConnectionInputSchema,
  finishCustomAutomationRunSchema,
  finishCustomAutomationSetupSchema,
  habitCheckInInputSchema,
  habitSuggestionAnswerSchema,
  hostedAgentKeys,
  idSchema,
  loadManagedMailHostSchema,
  mailInboxStatusSchema,
  mailMaintenanceRequestSchema,
  mailSummaryQuerySchema,
  maintenanceRunStatusSchema,
  managedMailCalibrationCandidateSchema,
  managedMailDecisionSchema,
  managedMailListSchema,
  managedMailProfileSchema,
  managedMailStateSchema,
  morningTimeSchema,
  openDecisionsResponseSchema,
  pairComputerSchema,
  planWeekTasksSchema,
  postAgentMessageSchema,
  prepareFinanceEvidenceRefreshInputSchema,
  previewFinanceBudgetStartInputSchema,
  previewFinanceReviewBatchInputSchema,
  previewFinanceReviewBatchUndoInputSchema,
  publishMailStatusSchema,
  recordFinanceMonthCloseInputSchema,
  recordFinanceStatedDecisionsInputSchema,
  registerManagedMailHostSchema,
  registerWorkspaceAgentHostSchema,
  requestAgentSetupSchema,
  resetFinanceNotificationPreferencesSchema,
  restProgressSchema,
  ritualActionInputSchema,
  ritualDefinitionInputSchema,
  ritualResponseInputSchema,
  runComputerActionSchema,
  savedMailViewsSchema,
  sendManagedMailDecisionSchema,
  setAppearanceInputSchema,
  setComputerAccessSchema,
  setFinancePersonFactsInputSchema,
  specialistPromptSchema,
  specialistResultSchema,
  specialistWorkspaceSchema,
  startAgentRunSchema,
  startCustomAutomationRunSchema,
  suggestTaskFromMailSchema,
  surfaceCalendarConflictSchema,
  tasksAgentAnswerResultSchema,
  tasksAgentItemSchema,
  tasksAgentWriteResultSchema,
  tasksHostScopes,
  taskWorkspacePageSchema,
  textingRoutineRegistrationSchema,
  todayDecisionAlertsSchema,
  todayGlanceSchema,
  todayMorningBriefingUpdateSchema,
  todayPreferenceSchema,
  todayPublicationSchema,
  todaySetupSchema,
  todaySetupStepSchema,
  undoFinanceStatedDecisionInputSchema,
  undoHabitSuggestionInputSchema,
  updateCloudAccountInputSchema,
  updateComputerSchema,
  updateCustomAutomationSchema,
  updateFinanceAgentStepsInputSchema,
  updateHabitInputSchema,
  updateManagedMailDecisionSchema,
  updateManagedMailListSchema,
  updateManagedMailProfileSchema,
  updateWorkspaceSettingsSchema,
  upsertManagedMailDecisionSchema,
  weeklyPreferenceSchema,
  weekTaskPicksSchema,
  workspaceChatTurnSchema,
  workspaceSearchQuerySchema,
  workspaceSettingsSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { invitationPhoneChallenge, invitationPhoneInput } from "./auth/invitation-phone.js";
import { waitlistConfirmInput, waitlistInput } from "./auth/waitlist.js";
import { notesOpenApiPaths } from "./notes/openapi.js";
import {
  eraseObservationInputSchema,
  observationInputSchema,
  trackerInputSchema,
  trackerSessionConfirmSchema,
  trackerSessionStartSchema,
  trackerSessionTransitionSchema,
} from "./routes/observations.js";

export function createOpenApiDocument(apiBaseUrl: string) {
  const security = [{ bearerAuth: [] }, { cookieAuth: [] }, { sessionAuth: [] }];
  const specialistWorkspaceParameter = {
    in: "path",
    name: "workspace",
    required: true,
    schema: { type: "string", enum: ["tasks", "calendar", "mail", "finances"] },
  };
  const taskReadScope = ["tasks:read"];
  const taskWriteScope = ["tasks:write"];
  const taskIdParameter = {
    in: "path",
    name: "id",
    required: true,
    schema: { format: "uuid", type: "string" },
  };
  const queryParameter = (name: string, schema: Record<string, unknown>) => ({
    in: "query",
    name,
    required: false,
    schema,
  });
  const paginationParameters = [
    queryParameter("cursor", { minLength: 1, type: "string" }),
    queryParameter("limit", { maximum: 100, minimum: 1, type: "integer" }),
  ];
  const recordId = {
    in: "path",
    name: "id",
    required: true,
    schema: { type: "string", format: "uuid" },
  };
  const jsonRequest = (schema: string, required = true) => ({
    content: { "application/json": { schema: { $ref: `#/components/schemas/${schema}` } } },
    required,
  });
  const taskRead = (description: string) => ({
    security,
    responses: { 200: { description } },
    "x-required-scopes": taskReadScope,
  });
  const taskWrite = (description: string, schema?: string, status: 200 | 201 | 204 = 200) => ({
    ...(schema ? { requestBody: jsonRequest(schema) } : {}),
    security,
    responses: { [status]: { description } },
    "x-required-scopes": taskWriteScope,
  });
  const workspaceOperation = (
    description: string,
    response: string,
    scopes: string[],
    input?: string,
    status = 200,
    id = false,
  ) => ({
    description,
    security,
    "x-required-scopes": scopes,
    ...(id ? { parameters: [taskIdParameter] } : {}),
    ...(input ? { requestBody: jsonRequest(input) } : {}),
    responses: {
      [status]: {
        description,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${response}` } } },
      },
      403: { description: "Authorization unavailable" },
      409: {
        description: "Current evidence or intent changed; inspect saved state before retrying",
      },
    },
  });
  const savedViewsRead = {
    security,
    "x-required-scopes": ["mail:read"],
    responses: {
      200: {
        description:
          "Owner-scoped saved views and revision. Agents receive only views with all inboxes available.",
        headers: { "Cache-Control": { schema: { type: "string", const: "no-store" } } },
        content: {
          "application/json": { schema: z.toJSONSchema(savedMailViewsSchema, { io: "input" }) },
        },
      },
      403: { description: "Requires the listed Mail scopes" },
    },
  };
  const privateMailRead = (description: string, schema: Record<string, unknown>) => ({
    security,
    "x-required-scopes": ["mail:read"],
    requestBody: { required: true, content: { "application/json": { schema } } },
    responses: {
      200: {
        description,
        headers: { "Cache-Control": { schema: { type: "string", const: "no-store" } } },
      },
      400: { description: "Invalid Mail search" },
      401: { description: "Authentication required" },
      403: { description: "Mail read authorization required" },
    },
  });
  const hostedAgentParameter = {
    in: "path",
    name: "agent",
    required: true,
    schema: { type: "string", enum: [...hostedAgentKeys] },
  };
  const automationParameter = {
    in: "path",
    name: "id",
    required: true,
    schema: { type: "string", format: "uuid" },
  };
  const agentOperation = (description: string, input: z.ZodType) => ({
    security,
    requestBody: {
      required: true,
      content: { "application/json": { schema: z.toJSONSchema(input, { io: "input" }) } },
    },
    responses: { 200: { description } },
  });
  const mailPageInput = z.toJSONSchema(mailSummaryQuerySchema, { io: "input" });
  const mailPage = {
    ...mailPageInput,
    properties: {
      ...mailPageInput.properties,
      accountIds: { type: "string", description: "Comma-separated Mail account UUIDs" },
      // The shared client retains the GET wire format for these fields in JSON.
      limit: {
        oneOf: [
          mailPageInput.properties?.limit,
          { type: "string", pattern: "^([1-9][0-9]?|1[0-9]{2}|200)$" },
        ],
      },
    },
    dependentRequired: { beforeId: ["beforeReceivedAt"], beforeReceivedAt: ["beforeId"] },
  };
  const financeMaintenanceResultSchema = z.toJSONSchema(financeToolResultSchema, { io: "input" });
  return {
    components: {
      schemas: {
        OpenDecisionsResponse: z.toJSONSchema(openDecisionsResponseSchema),
        TodayGlanceResponse: z.toJSONSchema(z.object({ glance: todayGlanceSchema })),
        MailMaintenanceRequest: z.toJSONSchema(mailMaintenanceRequestSchema, { io: "input" }),
        MailStatusHistory: z.toJSONSchema(
          z.object({ statuses: z.array(mailInboxStatusSchema), nextBefore: z.string().nullable() }),
        ),
        MailPublishedStatus: z.toJSONSchema(z.object({ status: mailInboxStatusSchema })),
        PublishMailStatus: z.toJSONSchema(publishMailStatusSchema),
        ManagedMailState: z.toJSONSchema(managedMailStateSchema, { io: "input" }),
        ManagedMailProfile: z.toJSONSchema(z.object({ profile: managedMailProfileSchema }), {
          io: "input",
        }),
        ManagedMailList: z.toJSONSchema(z.object({ list: managedMailListSchema }), { io: "input" }),
        ManagedMailCalibration: z.toJSONSchema(
          z.object({ candidates: z.array(managedMailCalibrationCandidateSchema) }),
        ),
        ManagedMailDecision: z.toJSONSchema(z.object({ decision: managedMailDecisionSchema }), {
          io: "input",
        }),
        ManagedMailDecisionLookup: z.toJSONSchema(
          z.object({ decision: managedMailDecisionSchema.nullable() }),
          { io: "input" },
        ),
        ManagedMailSetup: z.toJSONSchema(
          z.object({ bootstrap: z.string(), schedules: z.array(automationHostScheduleSchema) }),
          { io: "input" },
        ),
        CancelManagedMailHost: z.toJSONSchema(z.object({ expectedVersion: z.int().positive() })),
        CancelledManagedMailHost: z.toJSONSchema(
          z.object({ schedule: automationHostScheduleSchema, retiredRunId: idSchema.nullable() }),
          { io: "input" },
        ),
        ManagedMailHost: z.toJSONSchema(
          z.object({ bootstrap: z.string(), schedule: automationHostScheduleSchema }),
          { io: "input" },
        ),
        RegisterCoordinatorHost: z.toJSONSchema(registerWorkspaceAgentHostSchema, { io: "input" }),
        AddCalendarEventFromMail: z.toJSONSchema(addCalendarEventFromMailSchema, { io: "input" }),
        AddedCalendarEventFromMail: z.toJSONSchema(addCalendarEventFromMailResultSchema),
        CalendarAgentEvents: z.toJSONSchema(
          z.object({ events: z.array(calendarAgentEventSchema) }),
        ),
        CalendarAgentEvent: z.toJSONSchema(z.object({ event: calendarAgentEventSchema })),
        SurfaceCalendarConflict: z.toJSONSchema(surfaceCalendarConflictSchema, { io: "input" }),
        CalendarConflictResult: z.toJSONSchema(calendarConflictResultSchema),
        SuggestTaskFromMail: z.toJSONSchema(suggestTaskFromMailSchema, { io: "input" }),
        CloseOutTask: z.toJSONSchema(closeOutTaskSchema, { io: "input" }),
        AskAboutStaleTask: z.toJSONSchema(askAboutStaleTaskSchema, { io: "input" }),
        TasksAgentWriteResult: z.toJSONSchema(tasksAgentWriteResultSchema),
        TasksAgentItems: z.toJSONSchema(z.object({ items: z.array(tasksAgentItemSchema) })),
        TasksAgentItem: z.toJSONSchema(z.object({ item: tasksAgentItemSchema })),
        AnswerTasksAgentItem: z.toJSONSchema(answerTasksAgentItemSchema, { io: "input" }),
        TasksAgentAnswerResult: z.toJSONSchema(tasksAgentAnswerResultSchema),
        PlanWeekTasks: z.toJSONSchema(planWeekTasksSchema, { io: "input" }),
        WeekTaskPicks: z.toJSONSchema(weekTaskPicksSchema),
        WeekTaskPlan: z.toJSONSchema(z.object({ plan: weekTaskPicksSchema.nullable() })),
        CoordinatorInstructions: z.toJSONSchema(
          z.object({
            instructions: z.string(),
            version: z.int(),
            schedule: automationHostScheduleSchema,
            channels: coordinatorChannelsSchema,
          }),
          { io: "input" },
        ),
        ManagedMailInstructions: z.toJSONSchema(
          z.object({
            instructions: z.string(),
            version: z.int(),
            schedule: automationHostScheduleSchema,
          }),
          { io: "input" },
        ),
        MailChatPage: z.toJSONSchema(
          z.object({
            upkeepConnected: z.boolean(),
            ready: z.literal(true),
            local: z.literal(false),
            thinking: z.literal(false),
            queued: z.int(),
            before: idSchema.nullable(),
            messages: z.array(
              z.object({
                id: idSchema,
                text: z.string(),
                direction: z.enum(["outbound", "inbound"]),
                authorKind: z.enum(["person", "agent"]),
                author: z.string().optional(),
                answeredBy: z.string().nullable().optional(),
              }),
            ),
          }),
        ),
        MailChatInput: z.toJSONSchema(
          z.object({ id: idSchema, text: z.string().min(1).max(1600) }),
        ),
        MailChatReceipt: z.toJSONSchema(z.object({ id: idSchema })),
        MailChatTurn: z.toJSONSchema(workspaceChatTurnSchema, { io: "input" }),
        MailChatPending: z.toJSONSchema(
          z.object({
            recent: z
              .array(
                z.object({
                  id: idSchema,
                  text: z.string(),
                  replyTo: idSchema.nullable(),
                  authorKind: z.enum(["person", "agent"]),
                  author: z.string().optional(),
                  answeredBy: z.string().nullable().optional(),
                }),
              )
              .optional(),
            pending: z.array(z.object({ id: idSchema, text: z.string(), deliveryId: idSchema })),
            reply: z
              .object({
                id: idSchema.nullable(),
                author: z.string(),
                answeredBy: z.string(),
              })
              .optional(),
          }),
        ),
        ManagedMailLink: z.toJSONSchema(z.object({ messageId: idSchema })),
        ManagedMailRead: z.toJSONSchema(
          z.object({
            read: z.boolean().optional(),
            expectedUpdatedAt: z.iso.datetime().optional(),
          }),
        ),
        RegisterManagedMailHost: z.toJSONSchema(registerManagedMailHostSchema, { io: "input" }),
        LoadManagedMailHost: z.toJSONSchema(loadManagedMailHostSchema, { io: "input" }),
        CreateManagedMailList: z.toJSONSchema(createManagedMailListSchema, { io: "input" }),
        UpdateManagedMailList: z.toJSONSchema(updateManagedMailListSchema, { io: "input" }),
        UpdateManagedMailProfile: z.toJSONSchema(updateManagedMailProfileSchema, { io: "input" }),
        UpsertManagedMailDecision: z.toJSONSchema(upsertManagedMailDecisionSchema, { io: "input" }),
        UpdateManagedMailDecision: z.toJSONSchema(updateManagedMailDecisionSchema, { io: "input" }),
        SendManagedMailDecision: z.toJSONSchema(sendManagedMailDecisionSchema, { io: "input" }),
        MorningTime: z.toJSONSchema(morningTimeSchema, { io: "input" }),
        TodayDecisionAlerts: z.toJSONSchema(todayDecisionAlertsSchema, {
          target: "draft-2020-12",
        }),
        TodayMorningBriefingUpdate: z.toJSONSchema(todayMorningBriefingUpdateSchema, {
          io: "input",
        }),
        TodaySetup: z.toJSONSchema(todaySetupSchema),
        TodaySetupStep: z.toJSONSchema(todaySetupStepSchema, { io: "input" }),
        TodayPreference: z.toJSONSchema(todayPreferenceSchema.or(weeklyPreferenceSchema), {
          io: "input",
        }),
        TodayPublication: z.toJSONSchema(todayPublicationSchema, { io: "input" }),
        SpecialistPrompt: z.toJSONSchema(specialistPromptSchema, { io: "input" }),
        SpecialistResult: z.toJSONSchema(specialistResultSchema, { io: "input" }),
        FinanceAttention: z.toJSONSchema(financeAttentionSnapshotSchema, { io: "input" }),
        FinanceAgentSteps: z.toJSONSchema(financeAgentStepsSchema, { io: "input" }),
        UpdateFinanceAgentSteps: z.toJSONSchema(updateFinanceAgentStepsInputSchema, {
          io: "input",
        }),
        FinanceGlance: z.toJSONSchema(financeGlanceResponseSchema, { io: "input" }),
        FinanceGlanceNeedsYou: z.toJSONSchema(financeGlanceNeedsYouSchema, { io: "input" }),
        FinanceBalanceHistory: z.toJSONSchema(financeBalanceHistoryResponseSchema, { io: "input" }),
        FinanceMonths: z.toJSONSchema(financeMonthsResponseSchema, { io: "input" }),
        FinancePayday: z.toJSONSchema(financePaydayResponseSchema, { io: "input" }),
        AnswerFinancePayday: z.toJSONSchema(answerFinancePaydaySchema, { io: "input" }),
        ChangeFinancePayday: z.toJSONSchema(changeFinancePaydaySchema, { io: "input" }),
        FinanceBudgetStart: z.toJSONSchema(financeBudgetStartPolicySchema.nullable(), {
          io: "input",
        }),
        FinanceBudgetStartPreview: z.toJSONSchema(financeBudgetStartPreviewSchema, { io: "input" }),
        PreviewFinanceBudgetStart: z.toJSONSchema(previewFinanceBudgetStartInputSchema, {
          io: "input",
        }),
        ApplyFinanceBudgetStart: z.toJSONSchema(applyFinanceBudgetStartInputSchema, {
          io: "input",
        }),
        FinanceOpeningPosition: z.toJSONSchema(financeOpeningPositionSchema, { io: "input" }),
        FinanceMonthClose: z.toJSONSchema(financeMonthCloseSchema, { io: "input" }),
        FinanceMonthCloseReceipt: z.toJSONSchema(financeMonthCloseReceiptSchema, { io: "input" }),
        RecordFinanceMonthClose: z.toJSONSchema(recordFinanceMonthCloseInputSchema, {
          io: "input",
        }),
        FinanceBudgetRollover: z.toJSONSchema(financeBudgetRolloverResponseSchema, {
          io: "input",
        }),
        ConfirmFinanceOpeningStatement: z.toJSONSchema(confirmFinanceOpeningStatementInputSchema, {
          io: "input",
        }),
        FinanceOpeningStatement: z.toJSONSchema(financeOpeningStatementSchema, { io: "input" }),
        PrepareFinanceEvidenceRefresh: z.toJSONSchema(prepareFinanceEvidenceRefreshInputSchema, {
          io: "input",
        }),
        FinanceEvidenceRefresh: z.toJSONSchema(financeEvidenceRefreshSchema, { io: "input" }),
        PreviewFinanceBatchUndo: z.toJSONSchema(previewFinanceReviewBatchUndoInputSchema, {
          io: "input",
        }),
        FinanceBatchUndo: z.toJSONSchema(financeReviewBatchUndoSchema, { io: "input" }),
        ApproveFinanceBatch: z.toJSONSchema(approveFinanceReviewBatchInputSchema, { io: "input" }),
        FinanceBatchContinuation: z.toJSONSchema(financeReviewBatchContinuationSchema.nullable(), {
          io: "input",
        }),
        FinanceDecisionDecline: z.toJSONSchema(financeDecisionDeclineSchema, { io: "input" }),
        FinancePersonFacts: z.toJSONSchema(financePersonFactsSchema, { io: "input" }),
        SetFinancePersonFacts: z.toJSONSchema(setFinancePersonFactsInputSchema, { io: "input" }),
        RecordFinanceStatedDecisions: z.toJSONSchema(recordFinanceStatedDecisionsInputSchema, {
          io: "input",
        }),
        FinanceStatedDecisions: z.toJSONSchema(financeStatedDecisionsResultSchema, { io: "input" }),
        FinanceStatedDecisionUndo: z.toJSONSchema(financeStatedDecisionUndoSchema, { io: "input" }),
        UndoFinanceStatedDecision: z.toJSONSchema(undoFinanceStatedDecisionInputSchema, {
          io: "input",
        }),
        FinanceAgentCardInput: z.toJSONSchema(financeConversationAgentCardInputSchema, {
          io: "input",
        }),
        FinanceAgentCardResult: z.toJSONSchema(
          z.object({ message: financeConversationMessageSchema }),
          { io: "input" },
        ),
        FinanceChatHistory: z.toJSONSchema(financeConversationHistoryPageSchema, { io: "input" }),

        FinanceReviewBacklog: z.toJSONSchema(financeReviewBacklogAssessmentSchema, { io: "input" }),
        FinanceReviewBacklogPage: z.toJSONSchema(financeReviewBacklogPageSchema, { io: "input" }),
        FinanceReviewBatch: z.toJSONSchema(financeReviewBatchRunSchema, { io: "input" }),
        PreviewFinanceReviewBatch: z.toJSONSchema(previewFinanceReviewBatchInputSchema, {
          io: "input",
        }),
        ExecuteFinanceReviewBatch: z.toJSONSchema(executeFinanceReviewBatchInputSchema, {
          io: "input",
        }),

        WaitlistRequest: z.toJSONSchema(waitlistInput, { io: "input" }),
        WaitlistConfirmation: z.toJSONSchema(waitlistConfirmInput, { io: "input" }),
        InvitationPhoneVerification: z.toJSONSchema(invitationPhoneInput, { io: "input" }),
        InvitationPhoneChallenge: z.toJSONSchema(invitationPhoneChallenge),
        AgentAccount: z.toJSONSchema(agentAccountSchema),
        AgentAccountRegistration: z.toJSONSchema(agentAccountRegistrationSchema),
        AgentAccountUpdate: z.toJSONSchema(agentAccountUpdateSchema),
        AgentAccessChoice: z.toJSONSchema(agentAccessChoiceSchema),
        AgentAccountLink: z.toJSONSchema(agentAccountLinkSchema),
        RitualDefinitionInput: z.toJSONSchema(ritualDefinitionInputSchema, { io: "input" }),
        AnswerCloudQuestionInput: z.toJSONSchema(answerCloudQuestionInputSchema, { io: "input" }),
        ChangeCloudFilesInput: z.toJSONSchema(changeCloudFilesInputSchema, { io: "input" }),
        FinishConnectionInput: z.toJSONSchema(finishConnectionInputSchema, { io: "input" }),
        ConnectCloudInput: z.toJSONSchema(connectCloudInputSchema, { io: "input" }),
        UpdateCloudAccountInput: z.toJSONSchema(updateCloudAccountInputSchema, { io: "input" }),
        AnswerComputerQuestionInput: z.toJSONSchema(answerComputerQuestionSchema, { io: "input" }),
        ComputerReport: z.toJSONSchema(computerReportSchema, { io: "input" }),
        PairComputerInput: z.toJSONSchema(pairComputerSchema, { io: "input" }),
        RunComputerActionInput: z.toJSONSchema(runComputerActionSchema, { io: "input" }),
        SetComputerAccessInput: z.toJSONSchema(setComputerAccessSchema, { io: "input" }),
        UpdateComputerInput: z.toJSONSchema(updateComputerSchema, { io: "input" }),
        SetAppearanceInput: z.toJSONSchema(setAppearanceInputSchema, { io: "input" }),
        CreateHabitInput: z.toJSONSchema(createHabitInputSchema, { io: "input" }),
        UpdateHabitInput: z.toJSONSchema(updateHabitInputSchema, { io: "input" }),
        HabitCheckInInput: z.toJSONSchema(habitCheckInInputSchema, { io: "input" }),
        HabitSuggestionAnswer: z.toJSONSchema(habitSuggestionAnswerSchema, { io: "input" }),
        UndoHabitSuggestionInput: z.toJSONSchema(undoHabitSuggestionInputSchema, { io: "input" }),
        TrackerInput: z.toJSONSchema(trackerInputSchema, { io: "input" }),
        ObservationInput: z.toJSONSchema(observationInputSchema, { io: "input" }),
        EraseObservationInput: z.toJSONSchema(eraseObservationInputSchema, { io: "input" }),
        TrackerSessionStartInput: z.toJSONSchema(trackerSessionStartSchema, { io: "input" }),
        TrackerSessionTransitionInput: z.toJSONSchema(trackerSessionTransitionSchema, {
          io: "input",
        }),
        TrackerSessionConfirmInput: z.toJSONSchema(trackerSessionConfirmSchema, { io: "input" }),
        RitualResponseInput: z.toJSONSchema(ritualResponseInputSchema, { io: "input" }),
        RitualActionInput: z.toJSONSchema(ritualActionInputSchema, { io: "input" }),
        TaskWorkspacePage: z.toJSONSchema(taskWorkspacePageSchema, { io: "input" }),
        FinanceMaintenanceHistoryPage: {
          properties: {
            items: {
              items: { $ref: "#/components/schemas/FinanceMaintenancePayload" },
              type: "array",
            },
            nextCursor: z.toJSONSchema(idSchema.nullable(), { io: "input" }),
          },
          required: ["items", "nextCursor"],
          type: "object",
        },
        FinanceMaintenanceInput: z.toJSONSchema(financeMaintenanceInputSchema, { io: "input" }),
        FinanceMaintenancePayload: z.toJSONSchema(financeMaintenancePayloadSchema, { io: "input" }),
        FinanceMaintenanceResult: {
          ...financeMaintenanceResultSchema,
          properties: {
            ...financeMaintenanceResultSchema.properties,
            data: { $ref: "#/components/schemas/FinanceMaintenancePayload" },
          },
        },
        TaskListArchiveInput: {
          additionalProperties: false,
          properties: {
            destinationListId: { format: "uuid", type: "string" },
            expectedRevision: { minimum: 1, type: "integer" },
            resolution: {
              enum: ["move_active_contents", "archive_contents_together", "cancel"],
              type: "string",
            },
          },
          type: "object",
        },
        TaskListCreateInput: {
          additionalProperties: false,
          properties: {
            color: { type: ["string", "null"] },
            description: { type: ["string", "null"] },
            idempotencyKey: { format: "uuid", type: "string" },
            name: { maxLength: 240, minLength: 1, type: "string" },
          },
          required: ["name"],
          type: "object",
        },
        TaskListUpdateInput: {
          additionalProperties: false,
          minProperties: 1,
          properties: {
            color: { type: ["string", "null"] },
            description: { type: ["string", "null"] },
            expectedRevision: { minimum: 1, type: "integer" },
            name: { maxLength: 240, minLength: 1, type: "string" },
          },
          type: "object",
        },
        TaskProjectArchiveInput: {
          additionalProperties: false,
          properties: { expectedRevision: { minimum: 1, type: "integer" } },
          type: "object",
        },
        TaskProjectCancelInput: {
          additionalProperties: false,
          properties: { expectedRevision: { minimum: 1, type: "integer" } },
          type: "object",
        },
        TaskProjectCompleteInput: {
          additionalProperties: false,
          properties: {
            destinationListId: { format: "uuid", type: "string" },
            destinationProjectId: { format: "uuid", type: "string" },
            expectedRevision: { minimum: 1, type: "integer" },
            resolution: {
              enum: [
                "complete_open_tasks",
                "cancel_open_tasks",
                "move_open_tasks",
                "keep_project_open",
              ],
              type: "string",
            },
          },
          type: "object",
        },
        TaskProjectCreateInput: {
          additionalProperties: false,
          properties: {
            idempotencyKey: { format: "uuid", type: "string" },
            listId: { format: "uuid", type: "string" },
            name: { maxLength: 240, minLength: 1, type: "string" },
            notes: { type: ["string", "null"] },
            targetDate: { format: "date", type: ["string", "null"] },
            why: { type: ["string", "null"] },
          },
          required: ["listId", "name"],
          type: "object",
        },
        TaskProjectMoveInput: {
          additionalProperties: false,
          properties: {
            destinationListId: { format: "uuid", type: "string" },
            expectedRevision: { minimum: 1, type: "integer" },
            previewToken: { maxLength: 512, minLength: 1, type: "string" },
          },
          required: ["destinationListId", "previewToken"],
          type: "object",
        },
        TaskProjectMovePreviewInput: {
          additionalProperties: false,
          properties: {
            destinationListId: { format: "uuid", type: "string" },
            expectedRevision: { minimum: 1, type: "integer" },
          },
          required: ["destinationListId"],
          type: "object",
        },
        TaskProjectUpdateInput: {
          additionalProperties: false,
          minProperties: 1,
          properties: {
            expectedRevision: { minimum: 1, type: "integer" },
            name: { maxLength: 240, minLength: 1, type: "string" },
            notes: { type: ["string", "null"] },
            targetDate: { format: "date", type: ["string", "null"] },
            why: { type: ["string", "null"] },
          },
          type: "object",
        },
        TaskCreateInput: {
          additionalProperties: false,
          properties: {
            activeReminder: { type: "boolean" },
            dueAt: { format: "date-time", type: ["string", "null"] },
            estimateMinutes: { maximum: 1440, minimum: 5, type: ["integer", "null"] },
            idempotencyKey: { format: "uuid", type: "string" },
            lifecycle: { enum: ["open", "completed", "cancelled"], type: "string" },
            listId: { format: "uuid", type: "string" },
            notes: { type: ["string", "null"] },
            priority: { enum: ["low", "medium", "high"], type: "string" },
            projectId: { format: "uuid", type: "string" },
            scheduledAt: { format: "date-time", type: ["string", "null"] },
            tags: { items: { type: "string" }, maxItems: 20, type: "array" },
            timezone: { type: ["string", "null"] },
            title: { maxLength: 240, minLength: 1, type: "string" },
            why: { type: ["string", "null"] },
            workDay: { format: "date", type: ["string", "null"] },
            recurrence: {
              description:
                "How the Task repeats; null for a one-off. Completing it adds the next occurrence once.",
              type: ["object", "null"],
            },
          },
          required: ["title"],
          type: "object",
        },
        TaskMoveInput: {
          additionalProperties: false,
          properties: {
            destinationListId: { format: "uuid", type: "string" },
            destinationProjectId: { format: "uuid", type: ["string", "null"] },
            expectedRevision: { minimum: 1, type: "integer" },
            previewToken: { maxLength: 512, minLength: 1, type: "string" },
          },
          required: ["destinationListId", "previewToken"],
          type: "object",
        },
        TaskMovePreviewInput: {
          additionalProperties: false,
          properties: {
            destinationListId: { format: "uuid", type: "string" },
            destinationProjectId: { format: "uuid", type: ["string", "null"] },
            expectedRevision: { minimum: 1, type: "integer" },
          },
          required: ["destinationListId"],
          type: "object",
        },
        TaskRevisionInput: {
          additionalProperties: false,
          properties: { expectedRevision: { minimum: 1, type: "integer" } },
          type: "object",
        },
        TaskUpdateInput: {
          additionalProperties: false,
          minProperties: 1,
          properties: {
            activeReminder: { type: "boolean" },
            dueAt: { format: "date-time", type: ["string", "null"] },
            estimateMinutes: { maximum: 1440, minimum: 5, type: ["integer", "null"] },
            expectedRevision: { minimum: 1, type: "integer" },
            notes: { type: ["string", "null"] },
            priority: { enum: ["low", "medium", "high"], type: "string" },
            scheduledAt: { format: "date-time", type: ["string", "null"] },
            tags: { items: { type: "string" }, maxItems: 20, type: "array" },
            timezone: { type: ["string", "null"] },
            title: { maxLength: 240, minLength: 1, type: "string" },
            why: { type: ["string", "null"] },
            workDay: { format: "date", type: ["string", "null"] },
            recurrence: {
              description:
                "How the Task repeats; null for a one-off. Completing it adds the next occurrence once.",
              type: ["object", "null"],
            },
          },
          type: "object",
        },
      },
      securitySchemes: {
        bearerAuth: { bearerFormat: "PersonalAccessToken", scheme: "bearer", type: "http" },
        cookieAuth: { in: "cookie", name: "personal_os_session", type: "apiKey" },
        sessionAuth: {
          description: "Desktop human session: `Session sess_…`",
          in: "header",
          name: "Authorization",
          type: "apiKey",
        },
      },
    },
    info: {
      description:
        "The shared reminders, calendar, mail, finance, and assistant data plane for people and agents.",
      title: "nohmi API",
      version: "0.1.0",
    },
    openapi: "3.1.0",
    paths: {
      "/v1/finances/attention": {
        get: workspaceOperation(
          "Canonical maintained-period attention and readiness",
          "FinanceAttention",
          ["finances:read"],
        ),
      },
      "/v1/finances/agent-steps": {
        get: workspaceOperation(
          "The Finance agent's hourly steps as the person sees them: defaults with titles and locked flags, the person's own steps, and the overlay version. Served with Cache-Control: no-store",
          "FinanceAgentSteps",
          ["finances:read"],
        ),
        put: {
          ...workspaceOperation(
            "Signed-in person only: save which steps are on, reworded or added, at the expected version. Locked steps can't change; a stale version returns 409",
            "FinanceAgentSteps",
            ["finances:write"],
            "UpdateFinanceAgentSteps",
          ),
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
        },
      },
      "/v1/finances/glance": {
        get: workspaceOperation(
          "One Finances verdict for widgets and Siri, served with Cache-Control: no-store: okay, heads up, can't tell or not set up, with one plain reason and no account numbers or charge list. Each read also records the verdict, storing the previous state when it changes",
          "FinanceGlance",
          ["finances:read"],
        ),
      },
      "/v1/finances/glance/needs-you": {
        get: workspaceOperation(
          "The next Finance question a yes or no settles, for the Needs you widget: one proposed category with the revisions its answer needs, or null, and how many questions are open. Served with Cache-Control: no-store; reading it changes nothing",
          "FinanceGlanceNeedsYou",
          ["finances:read"],
        ),
      },
      "/v1/finances/balance-history": {
        get: workspaceOperation(
          "The last balance each bank reported per account and day, up to 400 days back. Days with no change are left out and manual accounts have no history. Reading it changes nothing",
          "FinanceBalanceHistory",
          ["finances:read"],
        ),
      },
      "/v1/finances/months": {
        get: workspaceOperation(
          "What came in, went out and was kept in this month and up to six before it, where it went, how net worth moved, and a usual month averaged from the finished ones. Out is the Spending total for the same dates. A month that can't be reconciled has null totals and never affects the others. Reading it changes nothing",
          "FinanceMonths",
          ["finances:read"],
        ),
      },
      "/v1/finances/payday": {
        get: workspaceOperation(
          "The latest paycheck that arrived, what bills need before the next one, and one question per goal about holding part of it",
          "FinancePayday",
          ["finances:read"],
        ),
      },
      "/v1/finances/payday/answer": {
        post: workspaceOperation(
          "Hold the card’s exact amount until the next payday, or skip it. Moves no money and changes no budget or goal",
          "FinancePayday",
          ["finances:read", "finances:write"],
          "AnswerFinancePayday",
        ),
      },
      "/v1/finances/payday/moved": {
        post: workspaceOperation(
          "Record that the person moved a held amount, so Safe to spend stops subtracting it",
          "FinancePayday",
          ["finances:read", "finances:write"],
          "ChangeFinancePayday",
        ),
      },
      "/v1/finances/payday/undo": {
        post: workspaceOperation(
          "Take back the last payday answer",
          "FinancePayday",
          ["finances:read", "finances:write"],
          "ChangeFinancePayday",
        ),
      },
      "/v1/finances/payday/schedule/undo": {
        post: workspaceOperation(
          "Put back a confirmed pay schedule that nohmi corrected by itself. Only the person can; id is the income stream",
          "FinancePayday",
          ["finances:read", "finances:write"],
          "ChangeFinancePayday",
        ),
      },
      "/v1/finances/budget-start": {
        get: workspaceOperation("Approved first maintained month or null", "FinanceBudgetStart", [
          "finances:read",
        ]),
      },
      "/v1/finances/budget-start/previews": {
        post: workspaceOperation(
          "Exact before/after visibility preview without financial effects",
          "FinanceBudgetStartPreview",
          ["finances:read", "finances:write"],
          "PreviewFinanceBudgetStart",
          201,
        ),
      },
      "/v1/finances/budget-start/previews/{id}": {
        get: workspaceOperation(
          "Owner or originating agent preview",
          "FinanceBudgetStartPreview",
          ["finances:read"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/finances/budget-start/approve": {
        post: workspaceOperation(
          "Authenticated owner approval only; no agent self-approval",
          "FinanceBudgetStart",
          ["finances:write"],
          "ApplyFinanceBudgetStart",
        ),
      },
      "/v1/finances/person-facts": {
        get: workspaceOperation(
          "Both owner-only position inputs (commitments before the next payday and the protection floor) with state, amount, source (person, agent or inferred), basis, evidence and open question; lists every missing and inferred fact",
          "FinancePersonFacts",
          ["finances:read"],
        ),
        put: workspaceOperation(
          "Read current facts first, then supply expectedRevision for each update (null only for an absent row). Supported agent estimates require basis and remain qualified. Only authenticated owner confirmation verifies a fact and resolves its question; statedByPerson is rejected. Do not replay suppressed questions",
          "FinancePersonFacts",
          ["finances:read", "finances:write"],
          "SetFinancePersonFacts",
        ),
      },
      "/v1/finances/stated-decisions": {
        post: {
          ...workspaceOperation(
            "Agent records categories the person stated for unverified historical category changes; the agent stays the actor and the person the decider",
            "FinanceStatedDecisions",
            ["finances:read", "finances:write", "finances:execute"],
            "RecordFinanceStatedDecisions",
            201,
          ),
          // Agent credentials only: a signed-in session confirms in Finances Review instead.
          security: [{ bearerAuth: [] }],
        },
      },
      "/v1/finances/stated-decisions/{id}/undo": {
        post: workspaceOperation(
          "Agent or the signed-in owner retracts a stated decision exactly; refused if the transaction changed since; the historical change becomes unverified again",
          "FinanceStatedDecisionUndo",
          ["finances:read", "finances:write", "finances:execute"],
          "UndoFinanceStatedDecision",
          200,
          true,
        ),
      },
      "/v1/finances/budget-start/previews/{id}/decline": {
        post: workspaceOperation(
          "Authenticated owner decline only; the preview can no longer be approved",
          "FinanceDecisionDecline",
          ["finances:read", "finances:write"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/finances/budget/rollover": {
        get: {
          ...workspaceOperation(
            "A closed month by the owner's rollover settings: each line's carry, overrun coverage in give-way order, uncovered overrun (never borrowed from next month), the leftover destination and what carried into this month",
            "FinanceBudgetRollover",
            ["finances:read"],
          ),
          parameters: [queryParameter("month", { type: "string", pattern: "^[0-9]{4}-[0-9]{2}$" })],
        },
      },
      "/v1/finances/budget/close": {
        get: {
          ...workspaceOperation(
            "A month's recorded close or every blocker, with its projected result, revisions, forecast record and the selection to send back; defaults to last month",
            "FinanceMonthClose",
            ["finances:read"],
          ),
          parameters: [queryParameter("month", { type: "string", pattern: "^[0-9]{4}-[0-9]{2}$" })],
        },
        post: workspaceOperation(
          "Close a finished month or reopen its latest revision; agents also need finances:execute and the owner's review bypass. Reopening recalculates later closes' carry. Never moves money",
          "FinanceMonthCloseReceipt",
          ["finances:read", "finances:write"],
          "RecordFinanceMonthClose",
        ),
      },
      "/v1/finances/opening-position": {
        get: {
          ...workspaceOperation(
            "Qualified opening balances and exact missing evidence",
            "FinanceOpeningPosition",
            ["finances:read"],
          ),
          parameters: [
            {
              ...queryParameter("month", { type: "string", pattern: "^[0-9]{4}-[0-9]{2}$" }),
              required: true,
            },
          ],
        },
      },
      "/v1/finances/opening-statements": {
        post: workspaceOperation(
          "Owner confirms explicit opening evidence; never rewrites current balance",
          "FinanceOpeningStatement",
          ["finances:write"],
          "ConfirmFinanceOpeningStatement",
          201,
        ),
      },
      "/v1/finances/evidence-refresh": {
        post: workspaceOperation(
          "Persist exact-source refresh through existing provider scheduler",
          "FinanceEvidenceRefresh",
          ["finances:read", "finances:write", "finances:maintain"],
          "PrepareFinanceEvidenceRefresh",
          202,
        ),
      },
      "/v1/finances/evidence-refresh/{id}": {
        get: workspaceOperation(
          "Timestamped refresh receipt; freshness is separate from coverage",
          "FinanceEvidenceRefresh",
          ["finances:read"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/finances/review-batch-corrections": {
        post: workspaceOperation(
          "Exact revision-safe compensating preview",
          "FinanceBatchUndo",
          ["finances:read", "finances:write"],
          "PreviewFinanceBatchUndo",
          201,
        ),
      },
      "/v1/finances/review-batch-corrections/{id}": {
        get: workspaceOperation(
          "Saved correction outcomes",
          "FinanceBatchUndo",
          ["finances:read"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/finances/review-batch-corrections/{id}/execute": {
        post: workspaceOperation(
          "Owner execution, or the agent whose own authority applied every targeted effect",
          "FinanceBatchUndo",
          ["finances:read", "finances:write"],
          "ExecuteFinanceReviewBatch",
          200,
          true,
        ),
      },
      "/v1/finances/review-batch-corrections/{id}/decline": {
        post: workspaceOperation(
          "Authenticated owner decline only; the correction can no longer be applied",
          "FinanceDecisionDecline",
          ["finances:read", "finances:write"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/finances/review-batches/{id}/decline": {
        post: workspaceOperation(
          "Authenticated owner decline of an unapproved batch; approved batches are cancelled instead",
          "FinanceDecisionDecline",
          ["finances:read", "finances:write"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/finances/review-batches/{id}/approval": {
        get: workspaceOperation(
          "Durable exact-batch continuation state or null",
          "FinanceBatchContinuation",
          ["finances:read"],
          undefined,
          200,
          true,
        ),
        post: workspaceOperation(
          "Owner-only bounded one-batch approval; accepted is not executed",
          "FinanceBatchContinuation",
          ["finances:read", "finances:write"],
          "ApproveFinanceBatch",
          202,
          true,
        ),
      },
      "/v1/finances/review-batches/{id}/approval/cancel": {
        post: workspaceOperation(
          "Owner cancellation stops uncommitted work; applied effects remain",
          "FinanceBatchContinuation",
          ["finances:write"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/finances/conversation/agent/messages": {
        get: {
          ...workspaceOperation(
            "Bounded shared chat history for an authorized agent; no read acknowledgment",
            "FinanceChatHistory",
            ["finances:read"],
          ),
          parameters: [
            queryParameter("after", { type: "string" }),
            queryParameter("before", { type: "string" }),
            queryParameter("latest", { type: "string", enum: ["true"] }),
            queryParameter("limit", { type: "integer", minimum: 1, maximum: 100 }),
          ],
        },
      },
      "/v1/finances/conversation/agent/cards": {
        post: workspaceOperation(
          "Attributed linked annotation; never a human message or financial authorization",
          "FinanceAgentCardResult",
          ["finances:read", "finances:write", "finances:maintain"],
          "FinanceAgentCardInput",
          201,
        ),
      },

      "/v1/finances/review-backlog": {
        get: {
          security,
          "x-required-scopes": ["finances:read"],
          responses: {
            200: {
              description: "Complete historical assessment; flags and cases counted separately",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/FinanceReviewBacklog" },
                },
              },
            },
          },
        },
      },
      "/v1/finances/review-backlog/items": {
        get: {
          security,
          "x-required-scopes": ["finances:read"],
          parameters: [
            ...paginationParameters,
            queryParameter("group", {
              type: "string",
              enum: [
                "roundups",
                "internal_movements",
                "card_payments",
                "ambiguous_payments",
                "other_categorization",
              ],
            }),
          ],
          responses: {
            200: {
              description: "Snapshot-bound evidence page",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/FinanceReviewBacklogPage" },
                },
              },
            },
            409: { description: "Evidence changed; restart pagination" },
          },
        },
      },
      "/v1/finances/review-batches": {
        get: {
          security,
          "x-required-scopes": ["finances:read"],
          parameters: [queryParameter("limit", { type: "integer", minimum: 1, maximum: 50 })],
          responses: {
            200: {
              description: "Recent batches visible to this owner or originating agent",
              content: {
                "application/json": {
                  schema: {
                    type: "array",
                    items: { $ref: "#/components/schemas/FinanceReviewBatch" },
                  },
                },
              },
            },
          },
        },
        post: {
          security,
          "x-required-scopes": ["finances:read", "finances:write"],
          requestBody: jsonRequest("PreviewFinanceReviewBatch"),
          responses: {
            201: {
              description: "Durably saved exact manifest, without applying its decisions",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/FinanceReviewBatch" } },
              },
            },
            409: { description: "Stale evidence or reused key with another manifest" },
          },
        },
      },
      "/v1/finances/review-batches/{id}": {
        get: {
          security,
          "x-required-scopes": ["finances:read"],
          parameters: [taskIdParameter],
          responses: {
            200: {
              description: "Persisted decisions and per-item outcomes",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/FinanceReviewBatch" } },
              },
            },
            404: { description: "Batch not visible to this authorization" },
          },
        },
      },
      "/v1/finances/review-batches/{id}/execute": {
        post: {
          security,
          "x-required-scopes": ["finances:read", "finances:write"],
          description:
            "Owner confirmation or originating agent with finances:execute and current execution policy. Authority is rechecked for every item.",
          parameters: [taskIdParameter],
          requestBody: jsonRequest("ExecuteFinanceReviewBatch"),
          responses: {
            200: {
              description:
                "At most ten decisions processed; pending and exception outcomes remain explicit",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/FinanceReviewBatch" } },
              },
            },
            403: { description: "Execution authority unavailable or revoked" },
            409: { description: "Manifest fingerprint changed" },
          },
        },
      },
      "/v1/agent-accounts": {
        get: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          summary: "List the owner's shared agent profiles and connections",
          responses: {
            200: { description: "Owner-scoped directory" },
            403: { description: "Human session required" },
          },
        },
      },
      "/v1/agent-accounts/current": {
        get: {
          security: [{ bearerAuth: [] }],
          summary: "Read the authenticated connection's agent identity",
          responses: { 200: { description: "Agent account or null" } },
        },
        post: {
          security: [{ bearerAuth: [] }],
          summary: "Register or reuse the authenticated connection's identity",
          requestBody: jsonRequest("AgentAccountRegistration"),
          responses: { 200: { description: "Idempotently registered agent account" } },
        },
      },
      "/v1/agent-accounts/{id}": {
        patch: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          parameters: [taskIdParameter],
          summary: "Update an owner-controlled agent profile",
          requestBody: jsonRequest("AgentAccountUpdate"),
          responses: { 200: { description: "Updated profile; connection authority unchanged" } },
        },
      },
      "/v1/agent-accounts/connections": {
        get: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          summary: "List every app and key that can reach nohmi, with what each may do",
          responses: { 200: { description: "Connected apps, the most recently used first" } },
        },
      },
      "/v1/agent-accounts/connections/{id}": {
        delete: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          parameters: [taskIdParameter],
          summary: "Sign one app out, or end one key",
          responses: {
            204: { description: "Its sign-in no longer works" },
            404: { description: "It was already disconnected" },
          },
        },
        put: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          parameters: [taskIdParameter],
          summary: "Link a connection to an account or create a separate identity",
          requestBody: jsonRequest("AgentAccountLink"),
          responses: { 200: { description: "Linked account; connection authority unchanged" } },
        },
      },
      "/v1/agent-accounts/connections/{id}/access": {
        patch: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          parameters: [taskIdParameter],
          summary: "Set a connected app to off, read or change per area",
          requestBody: jsonRequest("AgentAccessChoice"),
          responses: {
            200: { description: "The connection's access now; it applies to its next request" },
            404: { description: "The app is no longer connected" },
          },
        },
      },
      "/v1/workspaces/{workspace}/search": {
        get: {
          security,
          summary: "Search all available synced workspace content, independent of view filters",
          parameters: [
            {
              name: "workspace",
              in: "path",
              required: true,
              schema: { type: "string", enum: ["calendar", "tasks", "mail", "finances", "notes"] },
            },
            {
              name: "q",
              in: "query",
              required: true,
              schema: { type: "string", minLength: 1, maxLength: 200 },
            },
            {
              name: "offset",
              in: "query",
              schema: { type: "integer", minimum: 0, maximum: 10000 },
            },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 50, default: 20 },
            },
            { name: "includeArchived", in: "query", schema: { type: "boolean", default: true } },
            {
              name: "kind",
              in: "query",
              schema: { type: "string", enum: ["all", "content", "reviews"], default: "all" },
            },
          ],
          responses: {
            200: {
              description:
                "Ranked items with bounded previews, internal destinations, nextOffset, coverage (synced, or without_message_text when a mail search looked only at subjects, people and previews) and any unavailable review source",
            },
            400: { description: "Invalid search" },
            401: { description: "Authentication required" },
            403: { description: "Workspace read scope required" },
          },
        },
      },
      "/v1/texting/agent/connections": {
        get: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          summary: "List the owner’s connections with texting read, write, and execute access",
          responses: { 200: { description: "Eligible connection IDs and labels" } },
        },
      },
      "/v1/texting/agent/routine": {
        put: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          summary: "Register the owner’s Claude reply routine",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: z.toJSONSchema(textingRoutineRegistrationSchema),
              },
            },
          },
          responses: {
            200: { description: "Registered routine ID" },
            403: { description: "Owner session and eligible connection required" },
          },
        },
      },
      "/v1/texting/notifications/preferences/finances": {
        delete: {
          security,
          summary: "Reset Finance notification overrides to global preferences; human session only",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: z.toJSONSchema(resetFinanceNotificationPreferencesSchema),
              },
            },
          },
          responses: {
            200: {
              description: "Finance now inherits global notification preferences",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { scope: { const: "finances" }, inherited: { const: true } },
                    required: ["scope", "inherited"],
                  },
                },
              },
            },
            403: { description: "Interactive Texting write and Finance read access required" },
            409: { description: "Override missing or revision changed" },
          },
        },
      },
      "/v1/workspaces/{workspace}/settings": {
        parameters: [
          {
            name: "workspace",
            in: "path",
            required: true,
            schema: { type: "string", enum: ["calendar", "tasks", "mail", "finances"] },
          },
        ],
        get: {
          security,
          summary: "Read account-owned workspace preferences",
          responses: {
            200: {
              description:
                "Resolved workspace-specific preferences and revision; revision zero denotes untouched defaults",
              content: { "application/json": { schema: z.toJSONSchema(workspaceSettingsSchema) } },
            },
          },
        },
        patch: {
          security,
          summary:
            "Update preferences with optimistic concurrency; the person or an agent they direct",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: z.toJSONSchema(updateWorkspaceSettingsSchema, { io: "input" }),
              },
            },
          },
          responses: {
            200: {
              description: "Saved preferences and incremented revision",
              content: { "application/json": { schema: z.toJSONSchema(workspaceSettingsSchema) } },
            },
            403: { description: "Interactive workspace write access required" },
            409: { description: "Preferences changed; reload before retrying" },
          },
        },
      },
      "/v1/desktop-release": {
        get: {
          summary: "Published official desktop installers and release notes",
          security: [],
          responses: {
            200: {
              description:
                "Available, not_published, unavailable or disabled for self-hosted deployments; only available includes release metadata",
            },
          },
        },
      },
      "/health/live": { get: { responses: { 200: { description: "Process is alive" } } } },
      "/health/ready": {
        get: {
          responses: {
            200: {
              description:
                "Dependencies are ready; archived production builds include their public source revision",
            },
          },
        },
      },
      "/v1/waitlist": {
        post: {
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/WaitlistRequest" } },
              "application/x-www-form-urlencoded": {
                schema: { $ref: "#/components/schemas/WaitlistRequest" },
              },
            },
          },
          responses: {
            200: { description: "Confirmation email accepted for a form submission" },
            204: { description: "Confirmation email accepted for a JSON submission" },
            503: { description: "Email delivery unavailable" },
            400: { description: "Invalid contact details" },
            429: { description: "Too many requests" },
          },
        },
      },
      "/v1/waitlist/confirm": {
        post: {
          security: [],
          requestBody: jsonRequest("WaitlistConfirmation"),
          responses: {
            204: { description: "Email confirmed" },
            400: { description: "Expired or invalid confirmation" },
          },
        },
      },
      "/v1/auth/register": { post: { responses: { 201: { description: "Account created" } } } },
      "/v1/auth/invitations/phone": {
        post: {
          security: [],
          requestBody: jsonRequest("InvitationPhoneVerification"),
          responses: {
            200: {
              description: "Phone verification challenge issued for a waitlist invitation",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/InvitationPhoneChallenge" },
                },
              },
            },
          },
        },
      },
      "/v1/auth/invitations/validate": {
        post: { responses: { 200: { description: "Invitation validity checked" } } },
      },
      "/v1/auth/login": { post: { responses: { 200: { description: "Session created" } } } },
      "/v1/auth/recovery": {
        post: { responses: { 204: { description: "Password recovery requested" } } },
      },
      "/v1/auth/password-reset": {
        post: { responses: { 204: { description: "Password reset" } } },
      },
      "/v1/auth/email-verification": {
        post: { security, responses: { 204: { description: "Confirmation email requested" } } },
      },
      "/v1/auth/email-verification/confirm": {
        post: { responses: { 200: { description: "Email confirmed" } } },
      },
      "/v1/auth/email-verification/code": {
        post: { security, responses: { 200: { description: "Email confirmed with its code" } } },
      },
      "/v1/auth/logout": {
        post: { security, responses: { 204: { description: "Session revoked" } } },
      },
      "/v1/me": {
        get: { security, responses: { 200: { description: "Current user" } } },
        patch: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          responses: {
            200: { description: "Current user updated" },
            403: { description: "Changing the email needs the current password" },
          },
        },
      },
      "/v1/me/delete": {
        post: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: z.toJSONSchema(deleteAccountInputSchema, { io: "input" }),
              },
            },
          },
          responses: {
            204: { description: "Account and its data deleted" },
            403: { description: "Wrong password, or not the person's own session" },
          },
        },
      },
      "/v1/setup": {
        patch: { security, responses: { 200: { description: "Account setup progress saved" } } },
      },
      "/v1/invitations": {
        get: { security, responses: { 200: { description: "Workspace invitations" } } },
        post: { security, responses: { 201: { description: "Invitation created" } } },
      },
      "/v1/sessions": {
        get: { security, responses: { 200: { description: "Active human sessions" } } },
      },
      "/v1/sessions/{id}": {
        delete: { security, responses: { 204: { description: "Session revoked" } } },
      },
      "/v1/access-tokens": {
        get: { security, responses: { 200: { description: "Agent tokens" } } },
        post: { security, responses: { 201: { description: "Agent token created" } } },
      },
      "/v1/access-tokens/{id}": {
        delete: { security, responses: { 204: { description: "Agent token revoked" } } },
      },
      "/v1/active-reminders/preferences": {
        get: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          responses: {
            200: {
              description:
                "Independent account creation defaults and revision. The legacy default is true only when both defaults are true.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: [
                      "defaultActiveReminder",
                      "defaultTaskActiveReminder",
                      "defaultReminderActiveReminder",
                      "revision",
                    ],
                    properties: {
                      defaultActiveReminder: { type: "boolean", deprecated: true },
                      defaultTaskActiveReminder: { type: "boolean" },
                      defaultReminderActiveReminder: { type: "boolean" },
                      revision: { type: "integer", minimum: 0 },
                    },
                  },
                },
              },
            },
          },
        },
        patch: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    {
                      type: "object",
                      required: [
                        "defaultTaskActiveReminder",
                        "defaultReminderActiveReminder",
                        "expectedRevision",
                      ],
                      additionalProperties: false,
                      properties: {
                        defaultTaskActiveReminder: { type: "boolean" },
                        defaultReminderActiveReminder: { type: "boolean" },
                        expectedRevision: { type: "integer", minimum: 0 },
                      },
                    },
                    {
                      type: "object",
                      description: "Legacy writes set both creation defaults.",
                      required: ["defaultActiveReminder", "expectedRevision"],
                      additionalProperties: false,
                      properties: {
                        defaultActiveReminder: { type: "boolean" },
                        expectedRevision: { type: "integer", minimum: 0 },
                      },
                    },
                  ],
                },
              },
            },
          },
          responses: {
            200: { description: "Saved active reminder preference" },
            409: { description: "Preference revision conflict" },
          },
        },
      },
      "/v1/desktop/active-reminders": {
        get: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          description:
            "Human-session-only paginated inventory of opted-in incomplete tasks/reminders, including all overdue ages and the next 24 hours. Shared tasks alert only their current assignee. Unassigned shared tasks are excluded. Cursors are owner-bound and expire after five minutes.",
          parameters: [
            { name: "cursor", in: "query", schema: { type: "string" } },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 100, default: 100 },
            },
          ],
          responses: {
            200: { description: "Active reminder candidate page with source concurrency tokens" },
          },
        },
      },
      "/v1/desktop/activity": {
        get: {
          security: [{ cookieAuth: [] }, { sessionAuth: [] }],
          description:
            "Human-only mail arrival feed. Omit cursor to establish a baseline without notifying for imported history. Persist returned cursor per user and server.",
          parameters: [
            { name: "cursor", in: "query", schema: { type: "string", pattern: "^[0-9]{1,19}$" } },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 100, default: 50 },
            },
          ],
          responses: {
            200: { description: "Mail arrivals, durable cursor, and hasMore" },
            401: { description: "Sign-in required" },
            403: { description: "Human session required" },
          },
        },
      },
      "/v1/today/dashboard": {
        get: {
          security,
          summary: "Read the current planning day, card slots, preferences and revision",
          responses: {
            200: {
              description:
                "Owner dashboard; cross-workspace summaries are redacted when source grants are incomplete",
            },
          },
        },
        put: {
          security,
          summary: "Publish or refresh the daily layout",
          requestBody: jsonRequest("TodayPublication"),
          responses: {
            200: { description: "Persisted dashboard" },
            409: { description: "Stale date, revision or publication state" },
          },
        },
      },
      "/v1/decisions/open": {
        get: {
          security,
          summary:
            "Read how many decisions wait in each workspace and the one in front of each, as the app asks them",
          responses: {
            200: {
              description:
                "Counts and front questions; a workspace that couldn't be read in full is not covered",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/OpenDecisionsResponse" },
                },
              },
            },
            403: { description: "Requires an interactive user session" },
          },
        },
      },
      "/v1/today/glance": {
        get: {
          security,
          summary:
            "Read the shared Today glance: verdict, needs-you rows, checklist, next event, money line, handled count and per-source coverage",
          parameters: [
            {
              ...queryParameter("timeZone", { maxLength: 100, minLength: 1, type: "string" }),
              description:
                "Where the person is now. Sets the day and every time in the answer; the account's planning time zone by default.",
            },
          ],
          responses: {
            200: {
              description:
                "Glance payload; sources the caller cannot read report no_access and contribute no rows",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/TodayGlanceResponse" },
                },
              },
            },
            400: { description: "Unknown time zone" },
            403: { description: "Requires today:read" },
          },
        },
      },
      "/v1/today/morning-time": {
        patch: {
          security,
          summary: "Set the daily brief hour in the user's planning timezone",
          requestBody: jsonRequest("MorningTime"),
          responses: {
            200: { description: "Updated dashboard and morning hour" },
            403: { description: "Today access required, and not a scheduled agent" },
            409: { description: "Dashboard changed" },
          },
        },
      },
      "/v1/today/setup": {
        get: {
          security,
          summary:
            "Read Today setup progress, the morning briefing setting and whether the agent order question was asked",
          responses: {
            200: {
              description: "Setup state; an account with no Today settings has the defaults",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/TodaySetup" } },
              },
            },
            403: { description: "Requires today:read" },
          },
        },
        post: {
          security,
          summary: "Record the first time a Today setup step happened; replays change nothing",
          requestBody: jsonRequest("TodaySetupStep"),
          responses: {
            200: { description: "Updated setup state" },
            403: { description: "Human session required" },
          },
        },
      },
      "/v1/today/morning-briefing": {
        patch: {
          security,
          summary:
            "Switch the daily morning notification on or off, or set its time in the planning time zone",
          requestBody: jsonRequest("TodayMorningBriefingUpdate"),
          responses: {
            200: { description: "Updated setup state" },
            403: { description: "Today access required, and not a scheduled agent" },
          },
        },
      },
      "/v1/today/decision-alerts": {
        patch: {
          security,
          summary: "Switch the alert for a Today choice that is about to close on or off",
          requestBody: jsonRequest("TodayDecisionAlerts"),
          responses: {
            200: { description: "Updated setup state" },
            403: { description: "Today access required, and not a scheduled agent" },
          },
        },
      },
      "/v1/today/preferences": {
        patch: {
          security,
          summary: "Save one interactive dashboard preference",
          requestBody: jsonRequest("TodayPreference"),
          responses: {
            200: { description: "Resolved dashboard" },
            409: { description: "Dashboard changed" },
          },
        },
      },
      "/v1/today/week-plan": {
        get: {
          security,
          summary: "Read this week’s plan, its yes/no cards and what was left out",
          description:
            "Needs today:read, tasks:read and calendar:read. weekOf is the Monday of this week or next week and defaults to the one being planned.",
          parameters: [queryParameter("weekOf", { type: "string", format: "date" })],
          responses: {
            200: { description: "The week’s plan" },
            400: { description: "Not this week or next week" },
          },
        },
      },
      "/v1/today/week-plan/prepare": {
        post: {
          security,
          summary: "Ask the plan’s suggested times as yes/no cards",
          description:
            "At most seven cards a week and half of its free time. The registered coordinator passes its scheduleId and may prepare a week once, when it is due.",
          responses: {
            200: { description: "The prepared plan" },
            403: { description: "Not the registered coordinator" },
            409: { description: "The plan, a task or a calendar changed, or the week is skipped" },
          },
        },
      },
      "/v1/today/week-plan/skip": {
        post: {
          security,
          summary: "Skip a week’s plan or resume it",
          responses: {
            200: { description: "The week’s plan" },
            409: { description: "The plan changed" },
          },
        },
      },
      "/v1/today/week-plan/automatic": {
        patch: {
          security,
          summary: "Choose whether the coordinator prepares the plan on Sundays",
          responses: { 200: { description: "The week’s plan" } },
        },
      },
      "/v1/progress": {
        get: {
          security,
          summary: "Read how every workspace is going",
          description:
            "The last twelve finished weeks (six months in Finances) compared with the person’s own usual. Workspaces outside the token’s scopes are listed in missing as withheld.",
          responses: { 200: { description: "Every readable workspace, the one behind first" } },
        },
      },
      "/v1/progress/rest": {
        put: {
          security,
          summary: "Put a suggestion off for four weeks, or take that back",
          requestBody: {
            required: true,
            content: { "application/json": { schema: z.toJSONSchema(restProgressSchema) } },
          },
          responses: { 200: { description: "Whether the suggestion is resting" } },
        },
      },
      "/v1/progress/{workspace}": {
        get: {
          security,
          parameters: [
            { in: "path", name: "workspace", required: true, schema: { type: "string" } },
          ],
          summary: "Read how one workspace is going",
          responses: {
            200: { description: "The workspace’s numbers, its usual and at most one suggestion" },
            403: { description: "The workspace’s read scope is required" },
          },
        },
      },
      "/v1/progress/{workspace}/records": {
        get: {
          security,
          parameters: [
            { in: "path", name: "workspace", required: true, schema: { type: "string" } },
            { ...queryParameter("measure", { type: "string" }), required: true },
            { ...queryParameter("period", { type: "string", format: "date" }), required: true },
          ],
          summary: "Read the records behind one number in one week",
          responses: {
            200: { description: "Up to 200 records, newest first, and how many there are" },
            404: { description: "Nothing is known about that week" },
          },
        },
      },
      "/v1/today/weekly-review": {
        get: {
          security,
          parameters: [queryParameter("periodStart", { type: "string", format: "date" })],
          responses: {
            200: {
              description:
                "Latest check-in or saved period with source-scoped counts and observations",
            },
          },
        },
        post: {
          security,
          description:
            "Save a full weekly review using all existing source scopes. The sources query parameter is rejected; use the human-only /v1/today/weekly-review/tasks path for Tasks-only saves.",
          responses: {
            200: {
              description: "Immutable snapshot for the latest completed Sunday–Saturday period",
            },
            400: { description: "Invalid or repeated source selection" },
            403: { description: "Source access denied" },
          },
        },
      },
      "/v1/today/weekly-review/tasks": {
        post: {
          security,
          description:
            "Human-only Tasks save requiring today:read, today:publish and tasks:read. Agents cannot save here. Narrows an existing saved week's response without replacing it. Rejects the sources query parameter; old servers return 404 without saving.",
          responses: {
            200: { description: "Tasks-only weekly snapshot with projected source coverage" },
            400: { description: "Source query selection is unsupported" },
            403: { description: "Human session and Tasks source access required" },
          },
        },
      },
      "/v1/today/weekly-review/carry-forward": {
        post: {
          security,
          summary: "Create the owner's chosen weekly follow-up once",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["periodStart", "kind"],
                  properties: {
                    periodStart: { type: "string", format: "date" },
                    kind: { enum: ["tasks", "reminders"] },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: "Saved follow-up task" },
            409: { description: "No unfinished commitments in this check-in" },
          },
        },
      },
      "/v1/today/specialists/{workspace}/requests": {
        parameters: [specialistWorkspaceParameter],
        get: {
          security,
          responses: { 200: { description: "Latest 50 requests in the authorized workspace" } },
        },
        post: {
          security,
          requestBody: jsonRequest("SpecialistPrompt"),
          responses: {
            200: { description: "Queued request or exact replay" },
            409: { description: "Request ID reused with different data" },
          },
        },
      },
      "/v1/today/specialists/{workspace}/requests/{id}/claim": {
        parameters: [specialistWorkspaceParameter, taskIdParameter],
        post: {
          security,
          responses: {
            200: { description: "Five-minute claim" },
            409: { description: "Request already claimed or answered" },
          },
        },
      },
      "/v1/today/specialists/{workspace}/requests/{id}/result": {
        parameters: [specialistWorkspaceParameter, taskIdParameter],
        put: {
          security,
          requestBody: jsonRequest("SpecialistResult"),
          responses: {
            200: { description: "Saved specialist answer" },
            409: { description: "Stale claim or conflicting answer" },
          },
        },
      },
      "/v1/daily-brief": {
        get: { security, responses: { 200: { description: "Time-aware daily brief" } } },
      },
      "/v1/weather": {
        get: { security, responses: { 200: { description: "Current weather for Today" } } },
      },
      ...notesOpenApiPaths(security),
      "/v1/goals": {
        get: { security, responses: { 200: { description: "Goals" } } },
        post: { security, responses: { 201: { description: "Goal created" } } },
      },
      "/v1/goals/{id}": {
        delete: {
          security,
          parameters: [
            {
              in: "query",
              name: "expectedUpdatedAt",
              required: true,
              schema: { type: "string", format: "date-time" },
            },
          ],
          responses: { 204: { description: "Goal deleted" }, 409: { description: "Goal changed" } },
        },
        patch: {
          security,
          description: "Send expectedUpdatedAt from the reviewed goal with the changes.",
          responses: { 200: { description: "Goal updated" }, 409: { description: "Goal changed" } },
        },
      },
      "/v1/goals/{id}/links": {
        post: {
          security,
          description:
            "Connect a parent goal, project, task, habit, motive or Finance goal. Repeating a link changes nothing, a new parent replaces the old one, and a loop of parents is refused.",
          responses: { 200: { description: "Goal with its links" } },
        },
      },
      "/v1/goals/{id}/links/{kind}/{targetId}": {
        delete: {
          security,
          description: "Disconnect one record. The record itself does not change.",
          responses: { 200: { description: "Goal with its links" } },
        },
      },
      "/v1/motives": {
        get: { security, responses: { 200: { description: "Motives" } } },
        post: { security, responses: { 201: { description: "Motive created" } } },
      },
      "/v1/motives/{id}": {
        delete: { security, responses: { 204: { description: "Motive deleted" } } },
        patch: { security, responses: { 200: { description: "Motive updated" } } },
      },
      "/v1/finances/status": {
        get: {
          parameters: [
            {
              in: "query",
              name: "start",
              required: false,
              schema: { format: "date", type: "string" },
            },
            {
              in: "query",
              name: "end",
              required: false,
              schema: { format: "date", type: "string" },
            },
            { in: "query", name: "entityType", required: false, schema: { type: "string" } },
            {
              in: "query",
              name: "targetId",
              required: false,
              schema: { format: "uuid", type: "string" },
            },
          ],
          security,
          responses: { 200: { description: "Authoritative Finance status" } },
        },
      },
      "/v1/finances/maintenance": {
        get: {
          parameters: [
            queryParameter("cursor", { format: "uuid", type: "string" }),
            queryParameter("limit", { default: 20, maximum: 100, minimum: 1, type: "integer" }),
            queryParameter("status", {
              enum: maintenanceRunStatusSchema.options,
              type: "string",
            }),
          ],
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/FinanceMaintenanceHistoryPage" },
                },
              },
              description: "Owned Finance maintenance history",
            },
            403: { description: "The caller lacks finances:read" },
            404: { description: "Finance maintenance history cursor not found for this user" },
          },
          security,
        },
        post: {
          requestBody: {
            content: {
              "application/json": {
                examples: {
                  allOutstanding: {
                    value: { operation: "start", scope: { type: "all_outstanding" } },
                  },
                  resume: {
                    value: {
                      operation: "resume",
                      runId: "11111111-1111-4111-8111-111111111111",
                    },
                  },
                  target: {
                    value: {
                      operation: "start",
                      scope: {
                        entityType: "finance_transaction",
                        id: "11111111-1111-4111-8111-111111111111",
                        type: "target",
                      },
                    },
                  },
                  window: {
                    value: {
                      operation: "start",
                      scope: { end: "2026-08-15", start: "2026-08-01", type: "window" },
                    },
                  },
                },
                schema: { $ref: "#/components/schemas/FinanceMaintenanceInput" },
              },
            },
            required: true,
          },
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/FinanceMaintenanceResult" },
                },
              },
              description: "Finance maintenance result with current durable run state",
            },
            403: { description: "The caller lacks finances:maintain" },
            404: { description: "Finance maintenance run not found for this user" },
            409: { description: "A conflicting Finance maintenance run or rulebook is active" },
          },
          security,
        },
      },
      "/v1/finances/maintenance/{id}": {
        get: {
          parameters: [
            { in: "path", name: "id", required: true, schema: { format: "uuid", type: "string" } },
          ],
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/FinanceMaintenancePayload" },
                },
              },
              description: "Owned Finance maintenance payload",
            },
            403: { description: "The caller lacks finances:read" },
            404: { description: "Finance maintenance run not found for this user" },
          },
          security,
        },
      },
      "/v1/mail/managed/statuses": {
        get: {
          ...workspaceOperation(
            "Read inbox status history",
            "MailStatusHistory",
            ["mail:read"],
            undefined,
            200,
            false,
          ),
          parameters: [
            { name: "before", in: "query", schema: { type: "string", format: "date-time" } },
          ],
        },
        post: workspaceOperation(
          "Publish the hourly inbox status",
          "MailPublishedStatus",
          ["mail:read", "mail:write"],
          "PublishMailStatus",
          200,
          false,
        ),
      },
      "/v1/mail/chat": {
        get: workspaceOperation(
          "Read Mail chat",
          "MailChatPage",
          ["mail:read"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/mail/chat/messages": {
        post: workspaceOperation(
          "Queue a message for the Mail agent",
          "MailChatReceipt",
          ["mail:read"],
          "MailChatInput",
          201,
          true,
        ),
      },
      "/v1/workspaces/{workspace}/chat/turn": {
        post: {
          ...workspaceOperation(
            "Read or answer queued messages in a workspace's channel as its agent. Mail (mail:read, mail:write) and Calendar (the Calendar agent's exact grant) are served; other workspaces answer 404 until their channel moves here.",
            "MailChatPending",
            ["mail:read", "mail:write"],
            "MailChatTurn",
            200,
            false,
          ),
          parameters: [
            {
              name: "workspace",
              in: "path",
              required: true,
              schema: { type: "string", enum: [...specialistWorkspaceSchema.options] },
            },
          ],
        },
      },
      "/v1/mail/chat/turn": {
        post: workspaceOperation(
          "Read or answer queued Mail chat (alias of the workspace channel turn)",
          "MailChatPending",
          ["mail:read", "mail:write"],
          "MailChatTurn",
          200,
          false,
        ),
      },
      "/v1/mail/managed/state": {
        get: workspaceOperation(
          "Read managed Mail state",
          "ManagedMailState",
          ["mail:read"],
          undefined,
          200,
          false,
        ),
      },
      "/v1/mail/managed/calibration": {
        get: workspaceOperation(
          "Owner reads recent inbox conversations for the setup check",
          "ManagedMailCalibration",
          ["mail:read"],
          undefined,
          200,
          false,
        ),
      },
      "/v1/mail/managed/hosts": {
        get: workspaceOperation(
          "Read external Mail schedules and install instructions",
          "ManagedMailSetup",
          ["mail:read"],
          undefined,
          200,
          false,
        ),
        post: workspaceOperation(
          "Register the calling external Mail host",
          "ManagedMailHost",
          ["mail:read", "mail:write"],
          "RegisterManagedMailHost",
          200,
          false,
        ),
      },
      "/v1/mail/managed/hosts/{id}/cancel": {
        post: workspaceOperation(
          "Owner disconnects a Mail host and retires its abandoned run",
          "CancelledManagedMailHost",
          ["mail:write"],
          "CancelManagedMailHost",
          200,
          true,
        ),
      },
      "/v1/mail/managed/hosts/instructions": {
        post: workspaceOperation(
          "Record this invocation and load fresh host instructions",
          "ManagedMailInstructions",
          ["mail:read", "mail:write"],
          "LoadManagedMailHost",
          200,
          false,
        ),
      },
      "/v1/today/coordinator/hosts": {
        get: workspaceOperation(
          "Read the coordinator's external schedules and install instructions",
          "ManagedMailSetup",
          ["today:read"],
          undefined,
          200,
          false,
        ),
        post: workspaceOperation(
          "Register the calling external coordinator host",
          "ManagedMailHost",
          [...coordinatorHostScopes],
          "RegisterCoordinatorHost",
          200,
          false,
        ),
      },
      "/v1/today/coordinator/hosts/{id}/cancel": {
        post: workspaceOperation(
          "Owner disconnects the coordinator host",
          "CancelledManagedMailHost",
          ["today:publish"],
          "CancelManagedMailHost",
          200,
          true,
        ),
      },
      "/v1/today/coordinator/hosts/instructions": {
        post: workspaceOperation(
          "Record this invocation and load fresh coordinator instructions",
          "CoordinatorInstructions",
          [...coordinatorHostScopes],
          "LoadManagedMailHost",
          200,
          false,
        ),
      },
      "/v1/calendar/agent/hosts": {
        get: workspaceOperation(
          "Read the Calendar agent's external schedules and install instructions",
          "ManagedMailSetup",
          ["calendar:read"],
          undefined,
          200,
          false,
        ),
        post: workspaceOperation(
          "Register the calling external Calendar agent host (exact Calendar agent grant)",
          "ManagedMailHost",
          [...calendarHostScopes],
          "RegisterCoordinatorHost",
          200,
          false,
        ),
      },
      "/v1/calendar/agent/hosts/{id}/cancel": {
        post: workspaceOperation(
          "Owner disconnects the Calendar agent",
          "CancelledManagedMailHost",
          ["calendar:write"],
          "CancelManagedMailHost",
          200,
          true,
        ),
      },
      "/v1/calendar/agent/hosts/instructions": {
        post: workspaceOperation(
          "Record this invocation and load fresh Calendar agent instructions",
          "ManagedMailInstructions",
          [...calendarHostScopes],
          "LoadManagedMailHost",
          200,
          false,
        ),
      },
      "/v1/calendar/chat": {
        get: workspaceOperation(
          "Owner reads the Calendar channel",
          "MailChatPage",
          ["calendar:read"],
          undefined,
          200,
          false,
        ),
      },
      "/v1/calendar/chat/messages": {
        post: workspaceOperation(
          "Owner writes to the Calendar channel",
          "MailChatReceipt",
          ["calendar:read"],
          "MailChatInput",
          201,
          false,
        ),
      },
      "/v1/calendar/agent/events": {
        get: workspaceOperation(
          "Read events the Calendar agent added from Mail, with Undo state",
          "CalendarAgentEvents",
          ["calendar:read"],
          undefined,
          200,
          false,
        ),
        post: workspaceOperation(
          "Calendar agent adds one event because a Mail message shows an agreed or given time",
          "AddedCalendarEventFromMail",
          [...calendarHostScopes],
          "AddCalendarEventFromMail",
          200,
          false,
        ),
      },
      "/v1/calendar/agent/events/{id}/undo": {
        post: workspaceOperation(
          "Undo an event the Calendar agent added",
          "CalendarAgentEvent",
          ["calendar:write"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/calendar/agent/conflicts": {
        post: workspaceOperation(
          "Calendar agent asks about a time clash once in the Calendar channel",
          "CalendarConflictResult",
          [...calendarHostScopes],
          "SurfaceCalendarConflict",
          200,
          false,
        ),
      },
      "/v1/tasks/agent/hosts": {
        get: workspaceOperation(
          "Read the Tasks agent's external schedules and install instructions",
          "ManagedMailSetup",
          ["tasks:read"],
          undefined,
          200,
          false,
        ),
        post: workspaceOperation(
          "Register the calling external Tasks agent host (exact Tasks agent grant)",
          "ManagedMailHost",
          [...tasksHostScopes],
          "RegisterCoordinatorHost",
          200,
          false,
        ),
      },
      "/v1/tasks/agent/hosts/{id}/cancel": {
        post: workspaceOperation(
          "Owner disconnects the Tasks agent",
          "CancelledManagedMailHost",
          ["tasks:write"],
          "CancelManagedMailHost",
          200,
          true,
        ),
      },
      "/v1/tasks/agent/hosts/instructions": {
        post: workspaceOperation(
          "Record this invocation and load fresh Tasks agent instructions",
          "ManagedMailInstructions",
          [...tasksHostScopes],
          "LoadManagedMailHost",
          200,
          false,
        ),
      },
      "/v1/tasks/agent/chat": {
        get: workspaceOperation(
          "Owner reads the Tasks channel",
          "MailChatPage",
          ["tasks:read"],
          undefined,
          200,
          false,
        ),
      },
      "/v1/tasks/agent/chat/messages": {
        post: workspaceOperation(
          "Owner writes to the Tasks channel",
          "MailChatReceipt",
          ["tasks:read"],
          "MailChatInput",
          201,
          false,
        ),
      },
      "/v1/tasks/agent/items": {
        get: workspaceOperation(
          "Read every waiting Tasks agent card and the 50 most recent handled items",
          "TasksAgentItems",
          ["tasks:read"],
          undefined,
          200,
          false,
        ),
      },
      "/v1/tasks/agent/suggestions": {
        post: workspaceOperation(
          "Tasks agent offers one to-do found in a Mail message as a yes/no card",
          "TasksAgentWriteResult",
          [...tasksHostScopes],
          "SuggestTaskFromMail",
          200,
          false,
        ),
      },
      "/v1/tasks/agent/close-outs": {
        post: workspaceOperation(
          "Tasks agent completes a task that evidence shows is done, with Undo",
          "TasksAgentWriteResult",
          [...tasksHostScopes],
          "CloseOutTask",
          200,
          false,
        ),
      },
      "/v1/tasks/agent/stale": {
        post: workspaceOperation(
          "Tasks agent asks once whether to drop a stale task or move its due date",
          "TasksAgentWriteResult",
          [...tasksHostScopes],
          "AskAboutStaleTask",
          200,
          false,
        ),
      },
      "/v1/tasks/agent/items/{id}/answer": {
        post: workspaceOperation(
          "Answer a Tasks agent card yes or no",
          "TasksAgentAnswerResult",
          ["tasks:write"],
          "AnswerTasksAgentItem",
          200,
          true,
        ),
      },
      "/v1/tasks/agent/items/{id}/undo": {
        post: workspaceOperation(
          "Undo a close-out, or an answer within the decision Undo window",
          "TasksAgentItem",
          ["tasks:write"],
          undefined,
          200,
          true,
        ),
      },
      "/v1/tasks/agent/week": {
        get: workspaceOperation(
          "Read the Sunday plan's task picks for a week (weekOf) or the latest week",
          "WeekTaskPlan",
          ["tasks:read"],
          undefined,
          200,
          false,
        ),
        post: workspaceOperation(
          "Tasks agent picks which tasks get time this week; Calendar picks when",
          "WeekTaskPicks",
          [...tasksHostScopes],
          "PlanWeekTasks",
          200,
          false,
        ),
      },
      "/v1/mail/managed/views": {
        get: savedViewsRead,
        patch: {
          ...savedViewsRead,
          "x-required-scopes": ["mail:read", "mail:write"],
          requestBody: {
            required: true,
            content: {
              "application/json": { schema: z.toJSONSchema(changeMailViewSchema, { io: "input" }) },
            },
          },
          responses: {
            ...savedViewsRead.responses,
            400: { description: "Invalid view or inbox selection" },
            404: { description: "Saved view unavailable" },
            409: { description: "Saved views changed. Reload before editing." },
          },
        },
      },
      "/v1/mail/managed/profile": {
        patch: workspaceOperation(
          "Owner updates the managed Mail profile",
          "ManagedMailProfile",
          ["mail:write"],
          "UpdateManagedMailProfile",
          200,
          false,
        ),
      },
      "/v1/mail/managed/lists": {
        post: workspaceOperation(
          "Create a managed list",
          "ManagedMailList",
          ["mail:read", "mail:write"],
          "CreateManagedMailList",
          201,
          false,
        ),
      },
      "/v1/mail/managed/lists/{id}": {
        patch: workspaceOperation(
          "Update a managed list",
          "ManagedMailList",
          ["mail:read", "mail:write"],
          "UpdateManagedMailList",
          200,
          true,
        ),
        delete: {
          parameters: [taskIdParameter],
          security,
          "x-required-scopes": ["mail:write"],
          responses: { 204: { description: "Owner deleted the managed list" } },
        },
      },
      "/v1/mail/managed/lists/{id}/messages": {
        post: workspaceOperation(
          "File one owned message",
          "ManagedMailList",
          ["mail:read", "mail:write"],
          "ManagedMailLink",
          200,
          true,
        ),
      },
      "/v1/mail/managed/lists/{id}/read": {
        patch: workspaceOperation(
          "Owner updates a list read state",
          "ManagedMailList",
          ["mail:write"],
          "ManagedMailRead",
          200,
          true,
        ),
      },
      "/v1/mail/managed/decisions/{id}": {
        get: workspaceOperation(
          "Read one thread decision",
          "ManagedMailDecisionLookup",
          ["mail:read"],
          undefined,
          200,
          true,
        ),
        put: workspaceOperation(
          "Prepare a versioned Mail decision",
          "ManagedMailDecision",
          ["mail:read", "mail:write"],
          "UpsertManagedMailDecision",
          200,
          true,
        ),
        patch: workspaceOperation(
          "Owner responds to a Mail decision",
          "ManagedMailDecision",
          ["mail:write"],
          "UpdateManagedMailDecision",
          200,
          true,
        ),
      },
      "/v1/mail/managed/decisions/{id}/send": {
        post: workspaceOperation(
          "Owner sends an exact reviewed reply",
          "ManagedMailDecision",
          ["mail:write"],
          "SendManagedMailDecision",
          200,
          true,
        ),
      },
      "/v1/mail/managed/preferences/{id}": {
        delete: {
          ...workspaceOperation("Owner removes an adopted Mail preference", "ManagedMailProfile", [
            "mail:write",
          ]),
          parameters: [{ ...taskIdParameter, schema: { type: "string" } }],
        },
      },
      "/v1/mail/managed/suggestions/{id}/adopt": {
        post: {
          ...workspaceOperation(
            "Owner adopts a suggested Mail preference",
            "ManagedMailProfile",
            ["mail:write"],
            undefined,
            200,
            false,
          ),
          parameters: [{ ...taskIdParameter, schema: { type: "string" } }],
        },
      },
      "/v1/mail/managed/lists/{id}/messages/{messageId}": {
        delete: {
          ...workspaceOperation("Remove one local membership", "ManagedMailList", [
            "mail:read",
            "mail:write",
          ]),
          parameters: [taskIdParameter, { ...taskIdParameter, name: "messageId" }],
        },
      },
      "/v1/mail/status": {
        get: {
          security,
          responses: { 200: { description: "Authoritative Mail stewardship status" } },
        },
      },
      "/v1/mail/maintenance": {
        post: {
          requestBody: jsonRequest("MailMaintenanceRequest", false),
          security,
          responses: {
            200: { description: "Durable Mail maintenance result with honest settlement" },
            403: { description: "The caller lacks mail:write" },
            409: { description: "A conflicting Mail maintenance run is active" },
          },
        },
      },
      "/v1/mail/maintenance/{id}": {
        get: {
          parameters: [taskIdParameter],
          security,
          responses: { 200: { description: "Owned Mail maintenance run" } },
        },
      },
      "/v1/mail/questions": {
        get: {
          parameters: [
            queryParameter("cursor", { minLength: 1, type: "string" }),
            queryParameter("limit", { maximum: 200, minimum: 1, type: "integer" }),
            queryParameter("status", { enum: ["open", "answered", "dismissed"], type: "string" }),
          ],
          security,
          responses: {
            200: { description: "Stored Mail questions, oldest first, with total and nextCursor" },
          },
        },
      },
      "/v1/mail/obligations": {
        get: {
          parameters: [
            queryParameter("cursor", { minLength: 1, type: "string" }),
            queryParameter("limit", { maximum: 200, minimum: 1, type: "integer" }),
            queryParameter("states", { type: "string" }),
          ],
          security,
          responses: {
            200: { description: "Mail obligations, oldest first, with total and nextCursor" },
          },
        },
      },
      "/v1/mail/reviews/{id}": {
        get: {
          parameters: [taskIdParameter],
          security,
          responses: { 200: { description: "Immutable Mail review artifact" } },
        },
      },
      "/v1/mail/threads/{id}/stewardship": {
        get: {
          parameters: [taskIdParameter],
          security,
          responses: { 200: { description: "Exact-thread stewardship ledger" } },
        },
      },
      "/v1/mail/threads/{id}/disposition": {
        put: {
          parameters: [taskIdParameter],
          security,
          responses: { 200: { description: "Revision-checked disposition" } },
        },
      },
      "/v1/mail/threads/{id}/obligations": {
        post: {
          parameters: [taskIdParameter],
          security,
          responses: { 201: { description: "Revision-bound Mail obligation" } },
        },
      },
      "/v1/mail/threads/{id}/response-brief/preview": {
        post: {
          parameters: [taskIdParameter],
          security,
          responses: { 200: { description: "Private non-transmittable response checklist" } },
        },
      },
      "/v1/mail/obligations/{id}": {
        patch: {
          parameters: [taskIdParameter],
          security,
          responses: { 200: { description: "Version-checked obligation" } },
        },
      },
      "/v1/mail/questions/answers": {
        post: {
          security,
          responses: {
            200: { description: "Mail answers saved, and questions skipped because they changed" },
          },
        },
      },
      "/v1/mail/questions/{id}/answer": {
        post: {
          parameters: [taskIdParameter],
          security,
          responses: { 200: { description: "Version-checked Mail answer" } },
        },
      },
      "/v1/mail/feedback": {
        post: {
          security,
          responses: { 201: { description: "Immutable Mail stewardship feedback" } },
        },
      },
      "/v1/reminders": {
        get: { security, responses: { 200: { description: "Reminder page" } } },
        post: { security, responses: { 201: { description: "Reminder created" } } },
      },
      "/v1/reminders/overdue-deferral-preview": {
        get: {
          security,
          responses: { 200: { description: "Exact read-only overdue deferral preview" } },
        },
      },
      "/v1/reminders/{id}": {
        delete: { security, responses: { 204: { description: "Reminder moved to trash" } } },
        get: { security, responses: { 200: { description: "Reminder" } } },
        patch: { security, responses: { 200: { description: "Reminder updated" } } },
      },
      "/v1/reminders/{id}/trash": {
        post: {
          security,
          responses: { 200: { description: "Guarded recoverable Reminder trash revision" } },
        },
      },
      "/v1/reminders/{id}/complete": {
        post: { security, responses: { 200: { description: "Reminder completed or reopened" } } },
      },
      "/v1/reminders/{id}/restore": {
        post: { security, responses: { 200: { description: "Reminder restored" } } },
      },
      "/v1/reminders/{id}/attention": {
        put: {
          security,
          responses: {
            200: { description: "Reminder attention item created or refreshed" },
          },
        },
      },
      "/v1/task-lists": {
        get: { ...taskRead("Task Lists"), parameters: paginationParameters },
        post: taskWrite("Task List created", "TaskListCreateInput", 201),
      },
      "/v1/task-lists/{id}": {
        get: { ...taskRead("Task List"), parameters: [taskIdParameter] },
        patch: {
          ...taskWrite("Task List updated", "TaskListUpdateInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-lists/{id}/archive": {
        post: {
          ...taskWrite("Task List archived", "TaskListArchiveInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-projects": {
        get: { ...taskRead("Task Projects"), parameters: paginationParameters },
        post: taskWrite("Task Project created", "TaskProjectCreateInput", 201),
      },
      "/v1/task-projects/{id}": {
        get: { ...taskRead("Task Project"), parameters: [taskIdParameter] },
        patch: {
          ...taskWrite("Task Project updated", "TaskProjectUpdateInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-projects/{id}/complete": {
        post: {
          ...taskWrite("Task Project completed", "TaskProjectCompleteInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-projects/{id}/cancel": {
        post: {
          ...taskWrite("Task Project cancelled", "TaskProjectCancelInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-projects/{id}/archive": {
        post: {
          ...taskWrite("Task Project archived", "TaskProjectArchiveInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-projects/{id}/move/preview": {
        post: {
          ...taskRead("Exact read-only Task Project move preview"),
          parameters: [taskIdParameter],
          requestBody: jsonRequest("TaskProjectMovePreviewInput"),
        },
      },
      "/v1/task-projects/{id}/move": {
        post: {
          ...taskWrite("Task Project and its Tasks moved", "TaskProjectMoveInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-templates": {
        get: taskRead("Reusable Projects with their tasks in order"),
        post: taskWrite("Project template saved", undefined, 201),
      },
      "/v1/task-templates/{id}": {
        patch: {
          ...taskWrite("Project template changed, deleted or brought back; later copies only"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-templates/{id}/copies": {
        post: {
          ...taskWrite("New Project and Tasks made from the template", undefined, 201),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-template-copies/{id}/undo": {
        post: {
          ...taskWrite("Untouched Tasks of the copy trashed; changed ones kept"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/task-workspace": {
        get: {
          security,
          description:
            "Read a globally filtered, grouped and sorted mixed Tasks/Reminders page. Both read scopes are required by default. kind=task requires only tasks:read; kind=reminder requires only reminders:read. Omitted status means open for All/Today/Upcoming and all for History/Trash. History includes terminal records or unavailable containers. readOnly marks unavailable containers outside Trash; Trash permits guarded restoration including Inbox fallback. deletedAt is independent. Today uses the user's planning timezone; Upcoming starts after today. Exact due/scheduled bounds are inclusive. Date groupKey is YYYY-MM-DD in that timezone; container keys are IDs; missing or ungrouped keys are none. Cursor is signed and bound to user, timezone and filters; it freezes the clock, not concurrent record changes. total is the matching count before cursor pagination.",
          "x-required-scopes": ["tasks:read", "reminders:read"],
          "x-required-scopes-by-kind": { task: ["tasks:read"], reminder: ["reminders:read"] },
          parameters: [
            ...paginationParameters,
            queryParameter("kind", {
              type: "string",
              enum: ["all", "task", "reminder"],
              default: "all",
            }),
            queryParameter("view", {
              type: "string",
              enum: ["all", "today", "upcoming", "history", "trash"],
              default: "all",
            }),
            queryParameter("status", {
              type: "string",
              enum: ["all", "open", "open_and_completed", "completed", "cancelled", "archived"],
            }),
            queryParameter("listId", { format: "uuid", type: "string" }),
            queryParameter("projectId", { format: "uuid", type: "string" }),
            queryParameter("query", { minLength: 1, maxLength: 200, type: "string" }),
            queryParameter("priority", { type: "string", enum: ["low", "medium", "high"] }),
            queryParameter("tag", { minLength: 1, maxLength: 60, type: "string" }),
            queryParameter("due", {
              type: "string",
              enum: ["any", "overdue", "none", "dated"],
              default: "any",
            }),
            queryParameter("reserved", {
              type: "string",
              enum: ["any", "none", "scheduled"],
              default: "any",
            }),
            queryParameter("workDay", { type: "string", enum: ["any", "none"] }),
            ...["dueAfter", "dueBefore", "scheduledAfter", "scheduledBefore"].map((name) =>
              queryParameter(name, { format: "date-time", type: "string" }),
            ),
            queryParameter("sort", {
              type: "string",
              enum: [
                "auto",
                "default",
                "date",
                "deadline",
                "reserved",
                "priority",
                "newest",
                "oldest",
                "title",
                "estimate",
              ],
              default: "default",
            }),
            queryParameter("group", {
              type: "string",
              enum: ["none", "date", "deadline", "list", "project"],
              default: "none",
            }),
          ],
          responses: {
            200: {
              description: "Task workspace page",
              content: {
                "application/json": { schema: { $ref: "#/components/schemas/TaskWorkspacePage" } },
              },
            },
            400: { description: "Invalid query, date bounds, or mismatched cursor" },
            403: { description: "Required task/reminder read scope missing" },
          },
        },
      },
      "/v1/tasks": {
        get: {
          ...taskRead("Task page"),
          parameters: [
            ...paginationParameters,
            queryParameter("lifecycle", {
              enum: ["open", "completed", "cancelled"],
              type: "string",
            }),
            queryParameter("listId", { format: "uuid", type: "string" }),
            queryParameter("projectId", { format: "uuid", type: "string" }),
            queryParameter("view", {
              enum: ["today", "upcoming", "scheduled", "completed", "cancelled", "trash"],
              type: "string",
            }),
            queryParameter("query", { maxLength: 200, minLength: 1, type: "string" }),
            queryParameter("dueAfter", { format: "date-time", type: "string" }),
            queryParameter("dueBefore", { format: "date-time", type: "string" }),
            queryParameter("scheduledAfter", { format: "date-time", type: "string" }),
            queryParameter("scheduledBefore", { format: "date-time", type: "string" }),
          ],
        },
        post: taskWrite("Task created", "TaskCreateInput", 201),
      },
      "/v1/tasks/{id}": {
        delete: {
          ...taskWrite("Task moved to Trash", "TaskRevisionInput", 204),
          deprecated: true,
          description:
            "Deprecated compatibility alias that moves the Task to recoverable Trash. Use the focused trash operation instead.",
          parameters: [taskIdParameter],
          requestBody: jsonRequest("TaskRevisionInput", false),
          "x-successor-operation": "POST /v1/tasks/{id}/trash",
        },
        get: {
          ...taskRead("Task"),
          parameters: [
            taskIdParameter,
            queryParameter("purpose", {
              type: "string",
              enum: ["due-alert"],
              description:
                "Restrict a fallback read to the current alert recipient. Other readers receive 404.",
            }),
          ],
        },
        patch: {
          ...taskWrite("Task updated", "TaskUpdateInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/tasks/{id}/complete": {
        post: {
          ...taskWrite("Task completed", "TaskRevisionInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/tasks/{id}/cancel": {
        post: {
          ...taskWrite("Task cancelled", "TaskRevisionInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/tasks/{id}/skip": {
        post: {
          ...taskWrite(
            "Occurrence of a repeating Task skipped, with the next occurrence or null",
            "TaskRevisionInput",
          ),
          parameters: [taskIdParameter],
        },
      },
      "/v1/tasks/{id}/reopen": {
        post: {
          ...taskWrite("Task reopened", "TaskRevisionInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/tasks/{id}/trash": {
        post: {
          ...taskWrite("Task moved to recoverable Trash", "TaskRevisionInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/tasks/{id}/restore": {
        post: {
          ...taskWrite("Task restored", "TaskRevisionInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/tasks/{id}/move/preview": {
        post: {
          ...taskRead("Exact read-only Task move preview"),
          parameters: [taskIdParameter],
          requestBody: jsonRequest("TaskMovePreviewInput"),
        },
      },
      "/v1/tasks/{id}/move": {
        post: {
          ...taskWrite("Task moved", "TaskMoveInput"),
          parameters: [taskIdParameter],
        },
      },
      "/v1/calendars": {
        get: { security, responses: { 200: { description: "Calendars" } } },
        post: { security, responses: { 201: { description: "Local calendar created" } } },
      },
      "/v1/calendars/commitments/preview": {
        post: {
          security,
          responses: { 200: { description: "Calendar commitment proposal preview" } },
        },
      },
      "/v1/calendars/reviews": {
        post: {
          security,
          responses: { 201: { description: "Immutable Calendar review created" } },
        },
      },
      "/v1/calendars/today": {
        get: {
          security,
          parameters: [
            {
              name: "privacy",
              in: "query",
              required: false,
              description:
                "full (default) or redacted; redacted shows private events only as busy time",
              schema: { type: "string", enum: ["full", "redacted"], default: "full" },
            },
          ],
          responses: {
            200: {
              description: "Next commitment, rest of today, this week's deadlines, free time",
            },
          },
        },
      },
      "/v1/calendars/status": {
        get: { security, responses: { 200: { description: "Calendar stewardship status" } } },
      },
      "/v1/calendars/{id}": {
        delete: { security, responses: { 204: { description: "Local calendar deleted" } } },
        patch: { security, responses: { 200: { description: "Local calendar updated" } } },
      },
      "/v1/calendars/{id}/selected": {
        patch: { security, responses: { 200: { description: "Calendar visibility changed" } } },
      },
      "/v1/events": {
        get: { security, responses: { 200: { description: "Unified events" } } },
        post: { security, responses: { 201: { description: "Event created" } } },
      },
      "/v1/events/copies": {
        get: {
          security,
          responses: { 200: { description: "Records folded into the events shown in a range" } },
        },
      },
      "/v1/events/{id}": {
        delete: { security, responses: { 204: { description: "Event deleted" } } },
        get: { security, responses: { 200: { description: "Event" } } },
        patch: { security, responses: { 200: { description: "Event updated" } } },
      },
      "/v1/events/{id}/blocks": {
        post: { security, responses: { 201: { description: "Linked calendar block created" } } },
      },
      "/v1/events/{id}/blocks/{blockId}": {
        delete: { security, responses: { 200: { description: "Linked calendar block removed" } } },
        patch: {
          security,
          responses: { 200: { description: "Linked calendar block privacy changed" } },
        },
      },
      "/v1/events/{id}/blocks/{blockId}/trash": {
        post: {
          security,
          responses: { 200: { description: "Linked calendar block removed with revision guards" } },
        },
      },
      "/v1/events/{id}/attention": {
        put: {
          security,
          responses: { 200: { description: "Calendar event attention item created or refreshed" } },
        },
      },
      "/v1/events/{id}/restore": {
        post: { security, responses: { 200: { description: "Event restored" } } },
      },
      "/v1/events/{id}/trash": {
        post: {
          security,
          responses: { 200: { description: "Event trashed with restorable revisions" } },
        },
      },
      "/v1/connection-problems": {
        get: {
          security,
          responses: {
            200: { description: "Connections that stopped bringing anything in, until they work" },
          },
        },
      },
      "/v1/connectors": {
        get: { security, responses: { 200: { description: "Calendar connections" } } },
      },
      "/v1/connectors/google/start": {
        post: { security, responses: { 200: { description: "Google authorization URL" } } },
      },
      "/v1/connectors/google/callback": {
        get: { responses: { 303: { description: "On to the app, which finishes it" } } },
      },
      "/v1/connectors/google/gmail/notifications": {
        post: {
          responses: {
            204: { description: "Authenticated Gmail change signal durably accepted" },
            401: { description: "Pub/Sub identity rejected" },
            404: { description: "Notification route or subscription unavailable" },
            503: { description: "Durable acknowledgement unavailable; provider should retry" },
          },
        },
      },
      "/v1/connectors/google/calendar/notifications": {
        post: {
          responses: {
            204: { description: "Verified Calendar change signal durably accepted" },
            400: { description: "Malformed notification headers" },
            404: { description: "Notification route or channel unavailable" },
            503: { description: "Durable acknowledgement unavailable; provider should retry" },
          },
        },
      },
      "/v1/connectors/authorization-attempts/finish": {
        post: {
          security,
          requestBody: jsonRequest("FinishConnectionInput"),
          description:
            "The person only. Finishes a sign-in they started at Google, Dropbox or X, and returns the app address that shows how it went.",
          responses: {
            200: { description: "Where to go next" },
            404: { description: "Started from another account, or no longer available" },
          },
        },
      },
      "/v1/connectors/authorization-attempts/{id}": {
        get: {
          security,
          responses: { 200: { description: "Safe connector authorization outcome" } },
        },
      },
      "/v1/connectors/icloud": {
        post: { security, responses: { 201: { description: "iCloud connected" } } },
      },
      "/v1/connectors/imap": {
        post: {
          security,
          responses: {
            201: { description: "IMAP mailbox verified and connected" },
            422: { description: "The mail server rejected the settings or login" },
            503: { description: "The mail server could not be reached" },
          },
        },
      },
      "/v1/connectors/imap/test": {
        post: {
          security,
          responses: {
            200: { description: "IMAP and SMTP sign-in succeeded; nothing was saved" },
            422: { description: "The mail server rejected the settings or login" },
            503: { description: "The mail server could not be reached" },
          },
        },
      },
      "/v1/connectors/{id}/sync": {
        post: {
          security,
          responses: {
            200: {
              description: "Synchronization pass completed; pending work continues at nextSyncAt",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["result"],
                    properties: {
                      result: {
                        type: "object",
                        required: ["changed"],
                        properties: {
                          changed: { type: "integer", minimum: 0 },
                          pending: { type: "boolean", default: false },
                          nextSyncAt: {
                            type: ["string", "null"],
                            format: "date-time",
                            default: null,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/v1/connectors/{id}": {
        delete: { security, responses: { 204: { description: "Connection removed" } } },
      },
      "/v1/x-bookmarks/connect/start": {
        post: { security, responses: { 200: { description: "X authorization URL" } } },
      },
      "/v1/x-bookmarks/callback": {
        get: { responses: { 303: { description: "On to the app, which finishes it" } } },
      },
      "/v1/x-bookmarks/account": {
        delete: { security, responses: { 204: { description: "X connection removed" } } },
        get: { security, responses: { 200: { description: "X connection" } } },
      },
      "/v1/x-bookmarks/folders": {
        get: { security, responses: { 200: { description: "X bookmark folders" } } },
      },
      "/v1/x-bookmarks/folder": {
        put: { security, responses: { 200: { description: "X bookmark folder selected" } } },
      },
      "/v1/x-bookmarks/sync": {
        post: { security, responses: { 200: { description: "X bookmarks synchronized" } } },
      },
      "/v1/x-bookmarks": {
        get: { security, responses: { 200: { description: "Synchronized X bookmarks" } } },
      },
      "/v1/mailboxes": {
        get: { security, responses: { 200: { description: "Connected mailboxes" } } },
      },
      "/v1/mail/setup-context": {
        get: { security, responses: { 200: { description: "Source-aware Mail setup context" } } },
      },
      "/v1/mail/drafts": {
        get: {
          security,
          parameters: [queryParameter("threadId", { format: "uuid", type: "string" })],
          responses: {
            200: {
              description:
                "Owned Mail drafts and send state; threadId lists only that conversation's drafts. A draft a managed Mail decision owns carries managedDecision: true and is edited from that decision.",
            },
          },
        },
        post: {
          security,
          responses: {
            201: {
              description:
                "Durable Mail draft created. An optional clientRequestId makes the create retryable: the same identity, account and content returns the original draft; other content is a 409 conflict.",
            },
          },
        },
      },
      "/v1/mail/drafts/{id}": {
        delete: {
          security,
          parameters: [
            {
              ...queryParameter("expectedUpdatedAt", { type: "string", format: "date-time" }),
              required: true,
            },
          ],
          responses: {
            204: { description: "Reviewed Mail draft deleted" },
            400: { description: "The reviewed revision is required" },
            409: { description: "The draft changed or is no longer editable" },
          },
        },
        patch: { security, responses: { 200: { description: "Mail draft updated" } } },
      },
      "/v1/mail/drafts/{id}/reconcile": {
        post: {
          security,
          responses: { 200: { description: "Uncertain Mail delivery reconciled by a human" } },
        },
      },
      "/v1/mail/send": {
        post: {
          security,
          responses: { 204: { description: "Exact confirmed draft submitted once" } },
        },
      },
      "/v1/workspaces/mail/search": {
        post: privateMailRead(
          "Search synced Mail content and available reviews",
          z.toJSONSchema(workspaceSearchQuerySchema, { io: "input" }),
        ),
      },
      "/v1/mail/thread-summaries": {
        post: privateMailRead("Body-free mail conversation summaries", mailPage),
        get: {
          security,
          responses: { 200: { description: "Body-free mail conversation summaries" } },
        },
      },
      "/v1/mail/threads": {
        post: privateMailRead("Unified mail conversations", mailPage),
        get: { security, responses: { 200: { description: "Unified mail conversations" } } },
      },
      "/v1/mail/threads/bulk": {
        post: { security, responses: { 200: { description: "Bounded Mail batch result" } } },
      },
      "/v1/mail/threads/{id}": {
        get: { security, responses: { 200: { description: "Mail conversation" } } },
        patch: { security, responses: { 200: { description: "Mail conversation updated" } } },
      },
      "/v1/mail/threads/{id}/attention": {
        put: {
          security,
          responses: { 200: { description: "Source-derived Mail attention item saved" } },
        },
      },
      "/v1/mail/threads/{id}/messages": {
        get: { security, responses: { 200: { description: "Mail conversation messages" } } },
      },
      "/v1/mail/inbox-summary": {
        get: {
          security,
          responses: {
            200: { description: "Plain-rule inbox counts: need a reply, waiting, filed today" },
          },
        },
      },
      "/v1/mail/glance": {
        get: {
          security,
          parameters: [queryParameter("accountIds", { type: "string" })],
          responses: {
            200: {
              description:
                "Versioned widget and voice glance: who needs a reply, who you are waiting on, the next new sender and handled today",
            },
          },
        },
      },
      "/v1/mail/recap": {
        get: {
          security,
          responses: {
            200: { description: "Filed, archived, snoozed and drafted without the person today" },
          },
        },
      },
      "/v1/mail/recap/undo": {
        post: { security, responses: { 200: { description: "Recap item undone" } } },
      },
      "/v1/mail/senders/screening": {
        get: {
          security,
          responses: { 200: { description: "Newest new sender waiting for a yes/no answer" } },
        },
      },
      "/v1/mail/senders/waiting": {
        get: {
          parameters: [
            queryParameter("cursor", { minLength: 1, type: "string" }),
            queryParameter("limit", { maximum: 200, minimum: 1, type: "integer" }),
          ],
          security,
          responses: {
            200: {
              description:
                "Every sender the new-sender card waits on, newest first, with total and nextCursor",
            },
          },
        },
      },
      "/v1/mail/senders/screened": {
        get: { security, responses: { 200: { description: "Answered senders, newest first" } } },
      },
      "/v1/mail/senders/screen": {
        put: {
          security,
          responses: {
            200: { description: "Sender let in, screened out, or returned to unanswered" },
          },
        },
      },
      "/v1/mail/senders/screen-batch": {
        put: {
          security,
          responses: {
            200: {
              description: "Up to 100 sender answers recorded together, or none of them",
            },
          },
        },
      },
      "/v1/mail/learning": {
        get: {
          security,
          responses: {
            200: { description: "Learned sender habits, domain suggestions and accepted rules" },
          },
        },
      },
      "/v1/mail/learning/answer": {
        post: {
          security,
          responses: {
            200: { description: "Suggestion answered, habit or rule removed, or answer undone" },
          },
        },
      },
      "/v1/mail/threads/{id}/keep-in-inbox": {
        post: {
          security,
          responses: {
            200: { description: "Conversation kept in the inbox, or returned to the rules" },
          },
        },
      },
      "/v1/mail/threads/{id}/snooze": {
        post: { security, responses: { 204: { description: "Mail conversation snoozed" } } },
        delete: { security, responses: { 204: { description: "Mail conversation snooze ended" } } },
      },
      "/v1/mail/rules": {
        get: { security, responses: { 200: { description: "Mail rules" } } },
        post: { security, responses: { 201: { description: "Mail rule created" } } },
      },
      "/v1/mail/rules/preview": {
        post: { security, responses: { 200: { description: "Mail rule preview" } } },
      },
      "/v1/mail/rules/{id}": {
        patch: { security, responses: { 200: { description: "Mail rule updated" } } },
      },
      "/v1/mail/rules/{id}/preview": {
        get: { security, responses: { 200: { description: "Saved Mail rule reviewed" } } },
      },
      "/v1/mail/rules/{id}/activate": {
        post: { security, responses: { 200: { description: "Reviewed Mail rule activated" } } },
      },
      "/v1/assistant/setup-status": {
        get: { security, responses: { 200: { description: "Agent setup status" } } },
      },
      "/v1/assistant/context": {
        get: {
          security,
          responses: { 200: { description: "Authenticated nohmi agent context" } },
        },
      },
      "/v1/assistant/setup-plan": {
        get: {
          security,
          responses: { 200: { description: "Current server-owned agent setup plan" } },
        },
      },
      "/v1/assistant/connection-guide": {
        get: { security, responses: { 200: { description: "Agent connection guide" } } },
      },
      "/v1/assistant/profiles/{domain}": {
        get: { security, responses: { 200: { description: "Domain preference profile" } } },
        put: { security, responses: { 200: { description: "Domain preference profile saved" } } },
      },
      "/v1/assistant/attention": {
        get: { security, responses: { 200: { description: "Domain attention items" } } },
        post: { security, responses: { 201: { description: "Attention item created" } } },
      },
      "/v1/assistant/attention/{domain}/{id}": {
        patch: { security, responses: { 200: { description: "Attention item updated" } } },
      },
      "/v1/rituals": {
        get: {
          security,
          parameters: [],
          "x-required-scopes": ["tracking:read"],
          responses: { 200: { description: "Ritual definitions" } },
        },
      },
      "/v1/rituals/current": {
        get: {
          security,
          parameters: [],
          "x-required-scopes": ["tracking:read"],
          responses: { 200: { description: "Current reconciled ritual" } },
        },
      },
      "/v1/rituals/history": {
        get: {
          security,
          parameters: [
            ...paginationParameters,
            queryParameter("ritualId", { type: "string", format: "uuid" }),
            queryParameter("dateFrom", { type: "string", format: "date" }),
            queryParameter("dateTo", { type: "string", format: "date" }),
            queryParameter("status", {
              type: "string",
              enum: ["pending", "completed", "skipped", "missed", "cancelled_configuration"],
            }),
            queryParameter("search", { type: "string", maxLength: 200 }),
            queryParameter("sort", { type: "string", enum: ["newest", "oldest"] }),
          ],
          "x-required-scopes": ["tracking:read"],
          responses: { 200: { description: "Paginated ritual history" } },
        },
      },
      "/v1/rituals/export": {
        get: {
          security,
          parameters: [],
          "x-required-scopes": ["tracking:read"],
          responses: { 200: { description: "Private ritual export; interactive user only" } },
        },
      },
      "/v1/trackers": {
        get: {
          security,
          "x-required-scopes": ["tracking:read"],
          description:
            "Owner trackers with authoritative kind, unit and privacy. Agent sessions never see sensitive trackers.",
          responses: { 200: { description: "Tracker definitions" } },
        },
        post: {
          security,
          requestBody: jsonRequest("TrackerInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Quantity and duration need a unit; yes/no and text have none.",
          responses: {
            201: { description: "Created tracker" },
            400: { description: "Invalid tracker" },
            403: {
              description:
                "Tracking write access required; only the person can add a private tracker",
            },
          },
        },
      },
      "/v1/trackers/{id}/archive": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Stops new logs; history, reads and erasure keep working.",
          responses: { 200: { description: "Archived" }, 404: { description: "Unavailable" } },
        },
      },
      "/v1/appearances": {
        get: {
          security,
          description:
            "The person or an agent they direct. The icon, color and description the person chose for their lists, projects, goals, habits, rituals, calendars, Finance records and mail lists. A record without an entry uses the standard look.",
          responses: { 200: { description: "Chosen appearances" } },
        },
      },
      "/v1/appearances/{kind}/{id}": {
        patch: {
          security,
          parameters: [
            {
              in: "path",
              name: "kind",
              required: true,
              schema: { type: "string", enum: appearanceKindSchema.options },
            },
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("SetAppearanceInput"),
          description:
            "The person or an agent they direct. Changes only the fields given; null returns to the standard look. Never changes the calendar or account at its provider.",
          responses: {
            200: { description: "Saved appearance" },
            404: { description: "Not one of this person's records" },
          },
        },
      },
      "/v1/cloud-storage": {
        get: {
          security,
          description:
            "Every storage account with how full it is, its cost, questions and recent changes. An agent the person directs needs storage:read and sees only the accounts they turned on.",
          responses: { 200: { description: "Cloud storage" } },
        },
      },
      "/v1/cloud-storage/connect": {
        post: {
          security,
          requestBody: jsonRequest("ConnectCloudInput"),
          description:
            "The person only. Returns the provider's sign-in address for the chosen reach, from totals only to changing files.",
          responses: { 200: { description: "Sign-in address" } },
        },
      },
      "/v1/cloud-storage/callback/dropbox": {
        get: {
          description:
            "Where Dropbox returns after sign-in. Always goes on to the app, which finishes the connection.",
          responses: { 303: { description: "Back to the app" } },
        },
      },
      "/v1/cloud-storage/icloud": {
        post: {
          security,
          description:
            "The person only. Adds iCloud, which one of their Macs reads the next time it reports.",
          responses: { 200: { description: "Cloud storage" } },
        },
      },
      "/v1/cloud-storage/refresh": {
        post: {
          security,
          description: "Asks for new readings. Nothing is read twice within two minutes.",
          responses: { 202: { description: "On its way" } },
        },
      },
      "/v1/cloud-storage/accounts/{id}": {
        patch: {
          security,
          parameters: [recordId],
          requestBody: jsonRequest("UpdateCloudAccountInput"),
          description:
            "The person only. What agents may do in one account, up to what the sign-in allows, or iCloud's plan size.",
          responses: {
            200: { description: "Cloud storage" },
            409: { description: "Needs a sign-in that allows more" },
          },
        },
        delete: {
          security,
          parameters: [recordId],
          description:
            "The person only. Forgets everything read from the account and ends the access. Files stay as they are.",
          responses: { 200: { description: "Cloud storage" } },
        },
      },
      "/v1/cloud-storage/accounts/{id}/answers": {
        post: {
          security,
          parameters: [recordId],
          requestBody: jsonRequest("AnswerCloudQuestionInput"),
          description: "The person only. Answers a question about one account.",
          responses: {
            200: { description: "Cloud storage" },
            409: { description: "Already settled" },
          },
        },
      },
      "/v1/cloud-storage/accounts/{id}/answers/{kind}": {
        delete: {
          security,
          parameters: [
            recordId,
            { in: "path", name: "kind", required: true, schema: { type: "string" } },
          ],
          description: "The person only. Takes an answer back, so the question can return.",
          responses: { 200: { description: "Cloud storage" } },
        },
      },
      "/v1/cloud-storage/accounts/{id}/file": {
        get: {
          security,
          parameters: [recordId, queryParameter("file", { type: "string" })],
          description:
            "One file's contents: text up to 200 KB, and a link that works for four hours. Opening is written to the activity log.",
          responses: { 200: { description: "The file" } },
        },
      },
      "/v1/cloud-storage/files": {
        get: {
          security,
          parameters: [
            queryParameter("q", { type: "string", maxLength: 200 }),
            queryParameter("accountId", { type: "string", format: "uuid" }),
            queryParameter("sort", { type: "string", enum: ["best", "largest", "oldest"] }),
            queryParameter("offset", { type: "integer", minimum: 0 }),
            queryParameter("limit", { type: "integer", minimum: 1, maximum: 100 }),
          ],
          description: "File names across accounts. `reading` lists accounts still being read.",
          responses: { 200: { description: "Files" } },
        },
      },
      "/v1/cloud-storage/changes": {
        post: {
          security,
          requestBody: jsonRequest("ChangeCloudFilesInput"),
          description:
            "Moves, renames or trashes up to 200 files as one request. An agent's request to trash anything waits for the person's yes.",
          responses: {
            202: { description: "The change, asked or on its way" },
            403: { description: "Changes are off for this account" },
            409: { description: "A file already has a change waiting" },
          },
        },
      },
      "/v1/cloud-storage/changes/{id}": {
        get: {
          security,
          parameters: [recordId],
          description: "How far one request got, file by file.",
          responses: { 200: { description: "The change" } },
        },
      },
      "/v1/cloud-storage/changes/{id}/answer": {
        post: {
          security,
          parameters: [recordId],
          description: "The person only. Yes sends the files to the trash and no leaves them.",
          responses: {
            200: { description: "Cloud storage" },
            409: { description: "Already answered" },
          },
        },
      },
      "/v1/cloud-storage/changes/{id}/undo": {
        post: {
          security,
          parameters: [recordId],
          description: "Puts every file of one request back, within 30 days.",
          responses: { 202: { description: "The change, being undone" } },
        },
      },
      "/v1/computers": {
        get: {
          security,
          description:
            "The person's computers with vitals, storage, open and recent actions, at most one question and what happened lately. An agent they direct sees only the computers they turned on for it, and never the question or who else has access.",
          responses: { 200: { description: "Computers" } },
        },
      },
      "/v1/computers/pairings": {
        post: {
          security,
          description:
            "The person or an agent they direct. One line to run on a new computer; its code works once, for 30 minutes.",
          responses: { 201: { description: "Setup lines" } },
        },
      },
      "/v1/computers/answers": {
        post: {
          security,
          requestBody: jsonRequest("AnswerComputerQuestionInput"),
          description: "The person only. Answers the one open question about their computers.",
          responses: {
            200: { description: "Computers after the answer" },
            409: { description: "Already answered, or no longer true" },
          },
        },
      },
      "/v1/computers/{id}": {
        patch: {
          security,
          parameters: [recordId],
          requestBody: jsonRequest("UpdateComputerInput"),
          description: "The person only. Renames a computer or says whether it stays on.",
          responses: { 200: { description: "Computers" } },
        },
        delete: {
          security,
          parameters: [recordId],
          description: "The person only. Forgets the computer and refuses its reporter.",
          responses: { 200: { description: "Computers" } },
        },
      },
      "/v1/computers/{id}/access": {
        put: {
          security,
          parameters: [recordId],
          requestBody: jsonRequest("SetComputerAccessInput"),
          description: "The person only. Off, Look or Run for one connected app on one computer.",
          responses: { 200: { description: "Computers" } },
        },
      },
      "/v1/computers/{id}/actions": {
        post: {
          security,
          parameters: [recordId],
          requestBody: jsonRequest("RunComputerActionInput"),
          description:
            "Wake, restart or clear. The person's own request starts at once. An agent needs Run on that computer: it may wake it, and anything else waits for the person's yes.",
          responses: {
            202: {
              description:
                "The action, asked or started. It is done only when a later report proves it.",
            },
            403: { description: "The app may only look" },
            409: { description: "Not possible now" },
          },
        },
      },
      "/v1/computer-reports": {
        post: {
          requestBody: jsonRequest("ComputerReport"),
          description:
            "Called by the reporter on a computer with `Authorization: Computer <token>`, which opens nothing else. Answers with what that computer is asked to do.",
          responses: { 200: { description: "Orders" }, 401: { description: "Removed" } },
        },
      },
      "/v1/computer-reports/pair": {
        post: {
          requestBody: jsonRequest("PairComputerInput"),
          description:
            "Called by the setup script. Trades a one-time code for the computer's token.",
          responses: {
            201: { description: "Token" },
            401: { description: "Used or expired code" },
          },
        },
      },
      "/v1/habits": {
        get: {
          security,
          "x-required-scopes": ["tracking:read"],
          description:
            "Habits with this week's days and at most one suggested time per habit and week. Agent sessions never see private habits, and see suggestions only with calendar:read. An open day has nothing recorded; it is not a missed day.",
          responses: { 200: { description: "Habits and suggestions" } },
        },
        post: {
          security,
          requestBody: jsonRequest("CreateHabitInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Repeating the client-chosen ID returns the same habit.",
          responses: {
            201: { description: "Created habit" },
            400: { description: "Invalid habit" },
          },
        },
      },
      "/v1/habits/{id}": {
        patch: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("UpdateHabitInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. A new target starts next Monday, except in the habit's first week.",
          responses: {
            200: { description: "Updated habit" },
            409: { description: "Changed since it was read" },
          },
        },
      },
      "/v1/habits/{id}/check-ins": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("HabitCheckInInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Logs a day of the current week, up to today. Undo with /v1/observations/trash.",
          responses: {
            200: { description: "Habit with the logged day" },
            400: { description: "Invalid day or value" },
          },
        },
      },
      "/v1/habits/{id}/suggestion": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("HabitSuggestionAnswer"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Accepting rechecks progress and free time, then plans one Task. It never logs the habit.",
          responses: {
            200: { description: "Recorded answer" },
            409: { description: "Changed since it was read" },
          },
        },
      },
      "/v1/habits/{id}/suggestion/undo": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("UndoHabitSuggestionInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Moves the planned Task to Trash and offers the suggestion again.",
          responses: { 204: { description: "Undone" } },
        },
      },
      "/v1/observations": {
        get: {
          security,
          parameters: [
            {
              in: "query",
              name: "trackerId",
              required: true,
              style: "form",
              explode: true,
              schema: { type: "array", items: { type: "string", format: "uuid" }, maxItems: 20 },
            },
            queryParameter("search", { type: "string", maxLength: 200 }),
            queryParameter("view", { type: "string", enum: ["active", "trash"] }),
          ],
          "x-required-scopes": ["tracking:read"],
          description:
            "view=trash lists trashed entries with a null total; trashed entries never count. Latest permitted entry per observation. Filtering precedes search and totals; an unreadable or sensitive tracker returns restricted coverage and a null total, never zero.",
          responses: { 200: { description: "Observation history with coverage" } },
        },
        post: {
          security,
          requestBody: jsonRequest("ObservationInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct: a direct entry. entryId and entryRevision identify the entry across retries and corrections; a retry with a changed payload conflicts.",
          responses: {
            200: { description: "Stored observation" },
            400: { description: "Invalid value for the tracker" },
            403: { description: "Tracker access denied" },
            409: { description: "Revision conflict, stale entry or changed retry payload" },
          },
        },
      },
      "/v1/observations/erase": {
        post: {
          security,
          requestBody: jsonRequest("EraseObservationInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "Human-only. Removes the payload and keeps only source identity so a replay cannot recreate it.",
          responses: {
            200: { description: "Erased observation" },
            404: { description: "Observation unavailable" },
            409: { description: "Revision conflict" },
          },
        },
      },
      "/v1/observations/trash": {
        post: {
          security,
          requestBody: jsonRequest("EraseObservationInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "Undo, for the person or an agent they direct. Moves an observation to Trash so it leaves history and totals; a retry is a no-op.",
          responses: {
            200: { description: "Trashed observation" },
            404: { description: "Observation unavailable" },
            409: { description: "Revision conflict" },
          },
        },
      },
      "/v1/observations/restore": {
        post: {
          security,
          requestBody: jsonRequest("EraseObservationInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Returns a trashed observation with its latest value.",
          responses: {
            200: { description: "Restored observation" },
            404: { description: "Observation unavailable" },
            409: { description: "Revision conflict" },
          },
        },
      },
      "/v1/observations/export": {
        get: {
          security,
          parameters: [],
          "x-required-scopes": ["tracking:read"],
          description:
            "Every readable, unerased observation with full revision history and Trash state. Agent sessions never receive sensitive trackers.",
          responses: { 200: { description: "Tracker and observation export" } },
        },
      },
      "/v1/tracker-sessions": {
        get: {
          security,
          "x-required-scopes": ["tracking:read"],
          description:
            "Running, paused and stopped-but-undecided sessions. Agent sessions never see a sensitive tracker's sessions.",
          responses: { 200: { description: "Tracker sessions" } },
        },
        post: {
          security,
          requestBody: jsonRequest("TrackerSessionStartInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Starts timing a duration tracker in minutes on the server clock; a retried start with the same id returns the same session, and a tracker allows one open session.",
          responses: {
            200: { description: "Session" },
            400: { description: "Not a duration tracker in minutes" },
            409: { description: "A session is already running for this tracker" },
          },
        },
      },
      "/v1/tracker-sessions/{id}/pause": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("TrackerSessionTransitionInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Repeating a transition that already happened is a no-op.",
          responses: {
            200: { description: "Session" },
            404: { description: "Session unavailable" },
            409: { description: "Revision conflict or invalid transition" },
          },
        },
      },
      "/v1/tracker-sessions/{id}/resume": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("TrackerSessionTransitionInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Paused time never counts as active time.",
          responses: {
            200: { description: "Session" },
            404: { description: "Session unavailable" },
            409: { description: "Revision conflict or invalid transition" },
          },
        },
      },
      "/v1/tracker-sessions/{id}/stop": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("TrackerSessionTransitionInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Stopping never logs; a second stop changes nothing.",
          responses: {
            200: { description: "Session" },
            404: { description: "Session unavailable" },
            409: { description: "Revision conflict or invalid transition" },
          },
        },
      },
      "/v1/tracker-sessions/{id}/discard": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],

          "x-required-scopes": ["tracking:read", "tracking:write"],
          description: "The person or an agent they direct. Leaves nothing logged.",
          responses: {
            200: { description: "Session" },
            404: { description: "Session unavailable" },
            409: { description: "Revision conflict or invalid transition" },
          },
        },
      },
      "/v1/tracker-sessions/{id}/confirm": {
        post: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: jsonRequest("TrackerSessionConfirmInput"),
          "x-required-scopes": ["tracking:read", "tracking:write"],
          description:
            "The person or an agent they direct. Logs one observation of the active or corrected minutes. Each correction uses the next confirmation revision and the observation revision the person saw.",
          responses: {
            200: { description: "Session" },
            404: { description: "Session unavailable" },
            409: { description: "Revision conflict or invalid transition" },
          },
        },
      },
      "/v1/rituals/{id}": {
        put: {
          security,
          requestBody: jsonRequest("RitualDefinitionInput"),
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          "x-required-scopes": ["tracking:read", "tracking:write"],
          responses: { 200: { description: "Revision-bound ritual configuration" } },
        },
      },
      "/v1/rituals/occurrences/{id}/responses/{stepId}": {
        put: {
          security,
          requestBody: jsonRequest("RitualResponseInput"),
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string" } },
            { in: "path", name: "stepId", required: true, schema: { type: "string" } },
          ],
          "x-required-scopes": ["tracking:read", "tracking:write"],
          responses: { 200: { description: "Save draft or submitted ritual response" } },
        },
      },
      "/v1/rituals/occurrences/{id}/actions": {
        post: {
          security,
          requestBody: jsonRequest("RitualActionInput"),
          parameters: [{ in: "path", name: "id", required: true, schema: { type: "string" } }],
          "x-required-scopes": ["tracking:read", "tracking:write"],
          responses: {
            200: { description: "Skip, undo a skip, or complete with optional follow-up" },
          },
        },
      },
      "/v1/rituals/{id}/data": {
        delete: {
          security,
          parameters: [
            { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          ],
          "x-required-scopes": ["tracking:read", "tracking:write"],
          responses: {
            204: { description: "Delete ritual and its history; interactive user only" },
          },
        },
      },
      "/v1/agents/setups": {
        post: agentOperation(
          "The signed-in person turns agents on: saves the request, adds the permissions those agents need to that app's connection, and returns the message to send there",
          requestAgentSetupSchema,
        ),
      },
      "/v1/agents/setups/{agent}": {
        delete: {
          security,
          parameters: [hostedAgentParameter],
          responses: { 204: { description: "Setup request withdrawn; interactive user only" } },
        },
      },
      "/v1/agents/setups/plans": {
        get: {
          security,
          parameters: [{ ...hostedAgentParameter, in: "query", required: false }],
          responses: {
            200: {
              description:
                "The scheduled tasks the calling agent's app should create, with their prompts and steps",
            },
          },
        },
      },
      "/v1/agents/setups/finish": {
        post: agentOperation(
          "The calling agent's app created the scheduled task; the agent is on",
          finishAgentSetupSchema,
        ),
      },
      "/v1/agents/runs": {
        post: agentOperation(
          "Start one run of an agent on its own connection: current instructions and the time to read from",
          startAgentRunSchema,
        ),
      },
      "/v1/agents/runs/finish": {
        post: agentOperation("Report how a run went", finishAgentRunSchema),
      },
      "/v1/agents/messages": {
        post: agentOperation(
          "Post once per key in the running agent's own channel, without a notification",
          postAgentMessageSchema,
        ),
      },
      "/v1/agents/{agent}/off": {
        post: {
          security,
          parameters: [hostedAgentParameter],
          responses: {
            204: { description: "Agent turned off on every connection; interactive user only" },
          },
        },
      },
      "/v1/agents/automations": {
        get: {
          security,
          responses: {
            200: {
              description:
                "The person's own automations with their steps and last run; for an agent also what is waiting to be set up in its app",
            },
          },
        },
        post: agentOperation("Save a new automation", createCustomAutomationSchema),
      },
      "/v1/agents/automations/{id}": {
        parameters: [automationParameter],
        patch: agentOperation(
          "Change an automation; an agent can't widen what it uses",
          updateCustomAutomationSchema,
        ),
        delete: {
          security,
          responses: { 204: { description: "Automation removed with its run history" } },
        },
      },
      "/v1/agents/automations/{id}/setup": {
        parameters: [automationParameter],
        post: agentOperation(
          "The calling agent's app created or moved the scheduled task",
          finishCustomAutomationSetupSchema,
        ),
      },
      "/v1/agents/automations/{id}/runs": {
        parameters: [automationParameter],
        post: agentOperation(
          "One run: its current instructions and the time to read from",
          startCustomAutomationRunSchema,
        ),
      },
      "/v1/agents/automations/runs/finish": {
        post: agentOperation("Report how a run went", finishCustomAutomationRunSchema),
      },
      "/v1/agents/overview": {
        get: {
          security,
          parameters: [
            {
              in: "query",
              name: "since",
              required: true,
              schema: { type: "string", format: "date-time" },
            },
          ],
          responses: {
            200: {
              description:
                "Each agent's state, steps, runs and changes since a moment at most two days ago, for the workspaces this account can open; interactive user only",
            },
          },
        },
      },
      "/v1/audit": {
        get: {
          security,
          parameters: [
            ...paginationParameters,
            {
              description: "Only what the person did, or only what was done for them",
              in: "query",
              name: "actor",
              schema: { type: "string", enum: ["agent", "user"] },
            },
            {
              description: "Leave out routine syncs and check-ins",
              in: "query",
              name: "changes",
              schema: { type: "string", enum: ["true"] },
            },
          ],
          responses: {
            200: {
              description: "Activity history, newest first, with nextCursor for older events",
            },
          },
        },
      },
    },
    servers: [{ url: apiBaseUrl }],
  } as const;
}
