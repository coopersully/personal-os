// Shared Tasks feature contracts for the Expo platform migration (NOH-140).
// Renderer-neutral: no React, DOM or React Native imports. Each pilot contract
// (destination, query, row tokens) adds its exports here.
export {
  interpretTaskCapture,
  reviewTaskCaptureHint,
  type TaskCapture,
  type TaskCaptureHint,
  type TaskCaptureProposal,
} from "./capture.js";
export {
  type TaskCompletionNotice,
  type TaskCompletionNoticeAction,
  type TaskCompletionNoticeOptions,
  type TaskCompletionResult,
  taskCompletionLoadingTitle,
  taskCompletionNotice,
} from "./completion-notice.js";
export {
  invalidTaskDestinationRecovery,
  parseTaskDestination,
  staleTaskDestinationRecovery,
  type TaskDestination,
  type TaskDestinationInvalidReason,
  type TaskDestinationOrigin,
  type TaskDestinationParseResult,
  type TaskDestinationRecovery,
  type TaskDestinationShape,
  type TaskEditorRoute,
  type TaskRecordKind,
  taskDestinationHref,
  taskDestinationReturnHref,
  taskDestinationReturnTarget,
  taskEditorRoute,
} from "./destination.js";
export {
  advanceTaskFocus,
  startTaskFocus,
  type TaskFocusCommand,
  type TaskFocusContext,
  type TaskFocusResult,
  type TaskFocusSnapshot,
} from "./focus.js";
export {
  completeTaskCommand,
  isTaskQueryKeyInScope,
  readTaskInScope,
  reconcileTaskCompletion,
  sameTaskQueryScope,
  TASK_DETAIL_STALE_TIME_MS,
  type TaskCachePlan,
  type TaskCompletionClient,
  type TaskCompletionOutcome,
  type TaskQueryScope,
  type TaskReadClient,
  TaskScopeChangedError,
  taskCompletionCachePlan,
  taskDetailQueryOptions,
  taskQueryKeys,
  taskQueryScope,
} from "./query.js";
