// Shared client session contracts (NOH-75). Renderer-neutral: no React, DOM, React
// Native or TanStack import. Apps inject their credential transport and report
// session facts; caches follow the scope this module decides is current.
export {
  type ClientSessionController,
  type ClientSessionEndReason,
  type ClientSessionEvent,
  type ClientSessionState,
  type ClientSessionTransition,
  createClientSessionController,
  type EndedClientSession,
  initialClientSessionState,
  reduceClientSession,
} from "./controller.js";
export {
  ClientScopeChangedError,
  type ClientSessionScope,
  clientSessionScope,
  isClientSessionScope,
  sameClientSessionScope,
} from "./scope.js";
export {
  CLIENT_TRANSPORT_KINDS,
  type ClientTransport,
  type ClientTransportKind,
  createTransportApiClient,
  readAuthenticatedScope,
} from "./transport.js";
