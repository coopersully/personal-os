// Shared Tasks feature contracts for the Expo platform migration (NOH-140).
// Renderer-neutral: no React, DOM or React Native imports. Each pilot contract
// (destination, query, row tokens) adds its exports here.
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
