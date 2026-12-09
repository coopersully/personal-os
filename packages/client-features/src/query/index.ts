// Shared scoped query and cache contracts (NOH-75). Renderer-neutral: no React, DOM,
// React Native or TanStack import; apps spread the options into their own useQuery.
export {
  acceptsPersistedResource,
  defineResourcePolicy,
  MAIL_MESSAGE_RESOURCE,
  MAIL_THREAD_SUMMARY_RESOURCE,
  type PersistedResource,
  RESOURCE_SENSITIVITIES,
  type ResourceOwner,
  type ResourcePolicy,
  ResourcePolicyError,
  type ResourceSensitivity,
  type ResourceStorage,
  resourceQueryMeta,
  shouldPersistQuery,
  TASK_DETAIL_RESOURCE,
} from "./policy.js";
export {
  applyScopedCachePlan,
  createCacheBoundSession,
  discardScopedQueries,
  isQueryKeyInScope,
  isQueryKeyOutsideScope,
  queryKeyScope,
  readInScope,
  type ScopedCachePlan,
  type ScopedQueryCache,
  type ScopedQueryKey,
  scopedQueryKey,
  scopedQueryOptions,
} from "./scoped.js";
export {
  isWorkspaceSettingsChangedDetail,
  type WorkspaceSettingsChangedDetail,
  workspaceSettingsChangedEvent,
} from "./settings-signal.js";
