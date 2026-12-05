// Shared Tasks feature contracts for the Expo platform migration (NOH-140).
// Renderer-neutral: no React, DOM or React Native imports. Each pilot contract
// (destination, query, row tokens) adds its exports here.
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
