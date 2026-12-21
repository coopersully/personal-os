/** Explicit semantic equivalences and owner boundaries for the typed workspace API audit.
 * A missing ordinary operation must get an adapter; it cannot be waived by the inventory test.
 */
export const workspaceApiExceptions = {
  applyCalendarSelection: {
    kind: "owner_interaction",
    reason:
      "Only the signed-in owner with Calendar read and write access can replace the complete selection after reviewing the current set.",
  },
  checkCalendarTime: {
    kind: "owner_interaction",
    reason:
      "The Calendar editor checks a private interval for the signed-in owner with Calendar read access. It can exclude the owner's event.",
  },
  mailChatTurn: {
    kind: "equivalent",
    tool: "process_mail_chat",
    reason:
      "The Mail-only HTTP turn is kept for existing Mail hosts; process_mail_chat and process_workspace_chat both use the shared workspace channel turn.",
  },
  getFinanceReviewQueue: {
    kind: "equivalent",
    tool: "get_finance_review_queue",
    reason:
      "The tool reads the same queue through getFinanceReviewQueuePage, which adds total and nextOffset.",
  },
  requestFinanceSync: {
    kind: "owner_interaction",
    reason:
      "Only a human session signals that the owner opened Finances. Agents explicitly sync selected accounts through sync_finance_accounts.",
    tool: "sync_finance_accounts",
  },
  recoverFinanceCreation: {
    kind: "owner_interaction",
    reason:
      "Only a signed-in owner can recover a manual account or transaction created by their form. Agents use their own scoped actions and receipts.",
  },
  listRecoverableFinanceConnections: {
    kind: "owner_interaction",
    reason:
      "Connection receipts let the owner resume an interrupted bank authorization from their signed-in client.",
  },
  getFinanceConversationReceipt: {
    kind: "owner_interaction",
    reason:
      "Only the sending client may recover its pending chat submission by its private intent key.",
  },
  getFinanceSetupDraft: {
    kind: "owner_interaction",
    reason:
      "The setup draft drives the owner's guided confirmation screens. Agents read the same pay, bills and accounts through the guided setup and recurring tools.",
  },
  confirmFinanceSetupDraft: {
    kind: "owner_interaction",
    reason:
      "Only the owner confirms or fixes what nohmi found during setup. Agents change pay and bills through their own reviewed tools.",
  },
  addFinanceSetupBill: {
    kind: "owner_interaction",
    reason:
      "The owner adds a repeating charge setup missed from their own transactions. Agents add and change bills through the reviewed recurring tools.",
  },
  getFinanceMailAccounts: {
    kind: "owner_interaction",
    reason:
      "Accounts found in the owner's Mail drive their own setup screen. Agents read linked accounts through the account tools and Mail through the Mail tools.",
  },
  scanFinanceMailAccounts: {
    kind: "owner_interaction",
    reason:
      "The owner starts a background look through their own mailboxes during setup. Agents search Mail through the Mail tools.",
  },
  answerFinanceMailAccount: {
    kind: "owner_interaction",
    reason: "Only the owner says whether a found account is theirs or closed.",
  },
  updateManagedMailProfile: {
    kind: "owner_consent",
    reason:
      "The owner chooses Mail goals, enabled lists, setup completion, and notification preferences.",
  },
  getManagedMailCalibration: {
    kind: "owner_interaction",
    reason:
      "The setup check shows the owner recent conversations to confirm or correct; agents read the saved answers through get_managed_mail_state.",
  },
  cancelManagedMailHost: {
    kind: "owner_consent",
    reason:
      "Only the owner can disconnect a registered external host and retire its abandoned Mail run.",
  },
  deleteManagedMailList: {
    kind: "owner_interaction",
    reason:
      "Only the owner may delete a complete managed list and its memberships. Agents can remove individual stale memberships.",
  },
  markManagedMailListRead: {
    kind: "owner_interaction",
    reason: "Only the owner marks their private list read or unread.",
  },
  updateManagedMailDecision: {
    kind: "owner_interaction",
    reason:
      "These actions record the owner's edit, snooze, dismissal or resolution against a reviewed decision.",
  },
  sendManagedMailDecision: {
    kind: "owner_consent",
    reason: "The owner chooses the exact response to send; preparation has no delivery authority.",
  },
  removeManagedMailPreference: {
    kind: "owner_consent",
    reason: "Only the owner can remove an adopted Mail preference.",
  },
  adoptManagedMailSuggestion: {
    kind: "owner_consent",
    reason: "Only the owner may turn repeated feedback into a standing preference.",
  },
  declineMailRule: {
    kind: "owner_consent",
    reason:
      "The signed-in person declines a proposed Mail rule against its current version. Agents may propose rules and inspect evidence.",
  },
  getManagerConversation: {
    kind: "owner_interaction",
    reason:
      "The shared manager transcript and delivery state belong to the signed-in person. Hosts consume their claimed messages through the texting protocol.",
  },
  postManagerMessage: {
    kind: "owner_interaction",
    reason:
      "The signed-in person authors manager messages and typed decision replies. Agents deliver their own response against a host claim.",
  },
  postConversationMessage: {
    kind: "owner_interaction",
    reason:
      "Only the signed-in person can post a human message to the SMS conversation from the app.",
  },
  getTextingAgentStatus: {
    kind: "owner_interaction",
    reason:
      "Human-only routine settings and paginated recovery history; agents claim one exact run with original connection authority.",
  },
  listTextingAgentConnections: {
    kind: "owner_interaction",
    reason:
      "The signed-in owner selects an eligible connection when setting up their reply routine.",
  },
  registerTextingRoutine: {
    kind: "owner_consent",
    reason:
      "Only the signed-in owner may bind a Claude trigger credential to their texting connection.",
  },
  configureTextingAgent: {
    kind: "owner_consent",
    reason:
      "Only the human opts into automatic SMS wakes and confirms subscription-only billing configuration.",
  },
  recoverTextingAgentRun: {
    kind: "owner_interaction",
    reason:
      "Only the human confirms the provider session is stopped or retries a definitely rejected request.",
  },
  confirmFinanceRecurringSchedule: {
    kind: "owner_consent",
    reason:
      "Only the authenticated human may record an explicit recurring schedule statement; agent projection reads cannot provide that consent.",
  },
  manageFinanceOccurrenceMatch: {
    kind: "owner_consent",
    reason:
      "Only the authenticated human may confirm or reverse an occurrence match against exact source revisions; agent read context cannot mutate match evidence.",
  },
  manageFinanceStatementCoverage: {
    kind: "owner_consent",
    reason:
      "Only the authenticated person can compare, attest or revoke statement coverage for their account.",
  },
  confirmFinanceBalanceBasis: {
    kind: "owner_consent",
    reason:
      "Only the authenticated human may confirm the account balance basis and historical inclusion statement; agents cannot manufacture this evidence.",
  },
  recoverFinanceSetupBudget: {
    kind: "owner_consent",
    reason:
      "Only the signed-in person can resume the interrupted approval for their setup budget. Agents can read budget versions separately.",
  },
  getFinanceBudgetRollover: {
    kind: "equivalent",
    tool: "maintain_finances",
    reason:
      "A start returns monthlyWork.rollover: the owner's rollover settings, last month's close by those settings and what carried into this month. get_finance_budget_status adds the carry to each category's remaining amount.",
  },
  listFinanceRecurringOccurrences: {
    kind: "equivalent",
    tool: "get_finance_cashflow",
    reason:
      "An explicit window returns the exact canonical recurring-occurrence view as qualifiedCashflow.schedule, including match history and unavailable sources.",
  },
  getFinanceConversationUnread: {
    kind: "owner_interaction",
    reason:
      "Only the human reads agent-message attention above their own rendered cursor; agent delivery ACK never marks messages read or exposes live private history.",
  },
  getFinanceActivityEvidence: {
    kind: "owner_interaction",
    reason:
      "Bounded private Activity audit/source evidence belongs to the authenticated human; agent financial readback is separately bound to original run authority.",
  },
  getFinanceConversationMessageContext: {
    kind: "owner_interaction",
    reason:
      "Only the authenticated human resolves a bounded owner-scoped source message in Chat; agents consume original run batches and cannot inspect live history through source links.",
  },
  listFinanceActivity: {
    kind: "owner_interaction",
    reason:
      "Private causal Activity history belongs to the human owner; agents receive only run-bound evidence and cannot inspect the live conversation through Activity.",
  },
  getFinanceConversationHostReadiness: {
    kind: "owner_interaction",
    reason:
      "The human inspects the selected host original-connection proof; hosts complete only an actually issued protocol challenge and cannot self-report verification.",
  },
  getFinanceConversationReadiness: {
    kind: "owner_interaction",
    reason:
      "The human UI reads its own sending readiness; hosts prove capability through the challenge exchange and consume only an existing run batch.",
  },
  getFinanceConversationHistory: {
    kind: "owner_interaction",
    reason:
      "Live conversation history belongs to the human owner; agents receive only the fixed batch captured by canonical maintenance, never a pre-start queue scan.",
  },
  updateFinanceAgentSteps: {
    kind: "owner_interaction",
    reason:
      "Only the signed-in person turns the Finance agent's steps on or off, rewords them or adds their own. Agents read the same steps through get_finance_agent_steps and cannot change their own instructions.",
  },
  sendFinanceConversationMessage: {
    kind: "owner_interaction",
    reason:
      "Only the authenticated human composes user messages; agent replies are bound to delivered source messages in an existing run.",
  },
  markFinanceConversationRendered: {
    kind: "owner_interaction",
    reason:
      "Only the human UI can advance its rendered read cursor; agent delivery acknowledgment is a separate operation and cannot mark messages read.",
  },
  issueFinanceConversationChallenge: {
    kind: "owner_interaction",
    reason:
      "Only the human initiates a capability challenge for the chosen host; an agent may exchange an issued challenge but cannot manufacture human intent.",
  },

  confirmFinanceBudgetBaselineQualification: {
    kind: "owner_consent",
    reason:
      "Only an authenticated human may confirm the exact reviewed baseline fingerprint; agent preparation cannot provide owner consent or activate a budget.",
  },
  saveAutomationHostFireToken: {
    kind: "owner_consent",
    reason:
      "External-host trigger credentials are owner-managed secrets; agents cannot replace their own host credentials.",
  },
  listFinanceAnswerContinuations: {
    kind: "equivalent",
    tool: "list_finance_answer_continuations",
    reason:
      "The MCP adapter uses the bounded cursor page method instead of the UI helper that drains all pages.",
  },
  getFinancePeriodReview: {
    kind: "equivalent",
    tool: "get_finance_period_review",
    reason:
      "The presentation endpoint carries the same complete typed FinancePeriodReview plus text and visual metadata.",
  },
  getPlaidLinkToken: {
    kind: "provider_consent",
    tool: "start_finance_account_connection",
    reason:
      "Web-only raw-token bootstrap; MCP returns a hosted provider URL. Provider login and MFA belong to the owner.",
  },
  completePlaidReconnect: {
    kind: "provider_consent",
    tool: "start_finance_account_connection",
    reason:
      "Completes the owner's web-only existing-Item update-mode consent; provider login and MFA remain with the owner.",
  },
  exchangePlaidToken: {
    kind: "equivalent",
    tool: "complete_finance_account_connection",
    reason:
      "MCP polls provider-confirmed consent and exchanges the token server-side; no provider secrets enter agent arguments.",
  },
  previewFinanceImport: {
    kind: "equivalent",
    tool: "import_finance_transactions",
    reason: "previewOnly runs the same account-scoped overlap and settlement inspection.",
  },
  previewFinanceRule: {
    kind: "equivalent",
    tool: "list_finance_rules",
    reason:
      "The preview argument inspects the same future rule and returns its revision for confirmation.",
  },
  importFinanceCsv: {
    kind: "equivalent",
    tool: "import_finance_transactions",
    reason: "Canonical preview and import commit preserve column mapping and source identity.",
  },
  mergeFinanceMerchants: {
    kind: "equivalent",
    tool: "merge_finance_merchants",
    reason: "Canonical merger wraps the same domain service with an idempotency key.",
  },
  updateFinanceMerchant: {
    kind: "equivalent",
    tool: "update_finance_merchant",
    reason: "Canonical merchant update delegates to the same owned merchant service.",
  },
  updateFinanceTransaction: {
    kind: "equivalent",
    tool: "update_finance_transaction",
    reason:
      "Canonical ledger edit and classification operations replace the portal compatibility endpoint; category learning remains an explicit separate decision.",
  },
  listMailThreadSummaries: {
    kind: "equivalent",
    tool: "list_mail",
    reason:
      "list_mail returns the same owner-scoped threads through the full thread contract; the body-free summary projection exists only so native lists can cache rows without message content.",
  },
  deleteEvent: {
    kind: "equivalent",
    tool: "delete_event",
    reason:
      "Tool uses revision-aware trash; legacy delete client method delegates to that same recoverable deletion API.",
  },
  deleteReminder: {
    kind: "equivalent",
    tool: "delete_reminder",
    reason: "Tool uses revision-aware trash instead of the legacy client shortcut.",
  },
  startTextingVerification: {
    kind: "owner_consent",
    reason:
      "Phone possession verification initiates an SMS and establishes a new messaging destination. The owner controls this consent.",
  },
  checkTextingVerification: {
    kind: "owner_consent",
    reason: "Phone possession challenge codes must not be supplied by an agent.",
  },
} as const;

export const runtimeScenarios = [
  {
    id: "finance-qualified-cashflow",
    file: "cashflow-window.integration.test.ts",
    purpose:
      "Authenticated explicit-window cash flow, exact account scope, unknown qualification and human-statement read boundaries",
  },
  {
    id: "finance-conversation",
    file: "conversation.integration.test.ts",
    purpose:
      "Authenticated original-host message proof, fixed-batch delivery, exact acknowledgment, causal reply, separate human rendered state and authority loss",
  },
  {
    id: "finance-ledger",
    file: "ledger.integration.test.ts",
    purpose:
      "Canonical edits, classification, splits, imports, merchant merge, reimbursements and goal lifecycles",
  },
  {
    id: "finance-planning",
    file: "planning.integration.test.ts",
    purpose: "Profiles, scenarios, budget plans/buckets, setup and recurring income/obligations",
  },
  {
    id: "finance-maintenance",
    file: "maintenance.integration.test.ts",
    purpose:
      "Prepared challenge read/submit, stale/replay checks and immutable historical period reports",
  },
  {
    id: "texting",
    file: "texting.integration.test.ts",
    purpose: "Controlled outbound SMS, receipt replay denial and private inbound claim projection",
  },
  {
    id: "query-discovery",
    file: "queries.integration.test.ts",
    purpose: "Every no-required-argument read, with real API authentication and migrated SQL",
  },
  {
    id: "authorization",
    file: "authorization.integration.test.ts",
    purpose: "Personal/OAuth credentials, bypass on/off, missing execute grant, expiry and refresh",
  },
  {
    id: "calendar",
    file: "calendar.integration.test.ts",
    purpose:
      "Local calendar creation, rename, selection, deletion, status/review and read-only discovery",
  },
  {
    id: "tasks",
    file: "tasks.integration.test.ts",
    purpose:
      "Task/list/project lifecycle, guarded move and mixed reminder reads under both bypass states",
  },
  {
    id: "mail",
    file: "mail.integration.test.ts",
    purpose: "Persisted draft CRUD and revision readback",
  },
  {
    id: "mail-views",
    file: "mail-views.integration.test.ts",
    purpose:
      "Scoped saved search CRUD, unavailable inboxes, actor audit and rollback under both bypass settings",
  },
  {
    id: "mail-send",
    file: "mail-send.integration.test.ts",
    purpose:
      "Controlled provider send, uncertain receipt reconciliation, no duplicate send, attachment transfer and isolation",
  },
  {
    id: "mail-stewardship",
    file: "mail-stewardship.integration.test.ts",
    purpose: "Populated obligations, disposition, question, brief and feedback queries",
  },
  {
    id: "finance",
    file: "finances.integration.test.ts",
    purpose: "Reporting, accounts, categories, exact budget activation and audit",
  },
  {
    id: "finance-review",
    file: "finance-review.integration.test.ts",
    purpose: "Explicit transfer review with preserved agent identity and stale replay rejection",
  },
  {
    id: "finance-policy",
    file: "budget-policy.integration.test.ts",
    purpose: "Baseline, policy lifecycle, proposals, persisted evaluation and withdrawal",
  },
  {
    id: "finance-sync",
    file: "finance-sync.integration.test.ts",
    purpose: "Controlled bank synchronization, persisted cursor and partial failure",
  },
  {
    id: "bank-consent",
    file: "bank-handoff.integration.test.ts",
    purpose: "Hosted URL, pending consent, completion, protected tokens and safe replay",
  },
  {
    id: "guidance",
    file: "guidance.integration.test.ts",
    purpose: "Active guidance provenance and owner approval distinction",
  },
  {
    id: "settings",
    file: "controls.integration.test.ts",
    purpose:
      "Four workspace settings/search APIs, revision conflicts and notification privacy inheritance",
  },
  {
    id: "host-recovery",
    file: "recovery.integration.test.ts",
    purpose: "Original-connection ownership, host metadata lifecycle and bypass denial",
  },
  {
    id: "sources",
    file: "sources.integration.test.ts",
    purpose: "Cross-workspace source ownership, effect grants and disconnection audit",
  },
] as const;
