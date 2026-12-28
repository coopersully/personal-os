import {
  type AccessScope,
  type AgentMutationPolicy,
  addressSource,
  type FeatureAccessPolicyId,
  featureAccessPolicies,
  isCalendarHostScopeSet,
  isScheduledAgentScopeSet,
  isTasksHostScopeSet,
} from "@personal-os/domain";
import type { Context, MiddlewareHandler } from "hono";
import type { z } from "zod";
import { missingScope } from "../auth/google-agent-access.js";
import type { ClientMetadata } from "../auth/service.js";
import { AppError } from "../errors.js";
import type { AppEnv } from "../types.js";

/** Shared route helpers. Feature route modules consume these; they do not
 * duplicate request parsing or authorization behavior. */
export async function parseBody<T>(context: Context, schema: z.ZodType<T>): Promise<T> {
  let value: unknown;
  try {
    value = await context.req.json();
  } catch {
    throw new AppError("invalid_request", "The request body must be valid JSON.");
  }
  return schema.parse(value);
}

export async function parseOptionalBody<T>(context: Context, schema: z.ZodType<T>): Promise<T> {
  const raw = await context.req.text();
  if (!raw.trim()) return schema.parse({});
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new AppError("invalid_request", "The request body must be valid JSON.");
  }
  return schema.parse(value);
}

export function requestMetadata(context: Context, trustProxy = false): ClientMetadata {
  return {
    ipAddress: requestIp(context, trustProxy),
    userAgent: context.req.header("user-agent") ?? null,
  };
}

function requestIp(context: Context, trustProxy = false): string | null {
  if (!trustProxy) return null;
  return context.req.header("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

/** Who a request counts against when its limit applies before anyone has signed in. */
export function requestSource(context: Context, trustProxy = false): string {
  return addressSource(requestIp(context, trustProxy) ?? "direct");
}

export function requireScope(scope: AccessScope): MiddlewareHandler<AppEnv> {
  return async (context, next) => {
    if (!context.get("principal").scopes.has(scope)) {
      throw missingScope(context.get("principal"), scope);
    }
    await next();
  };
}

/** Apply a domain's shared read/write scopes and agent mutation policy. */
export function requireFeatureAccess(feature: FeatureAccessPolicyId): MiddlewareHandler<AppEnv> {
  const policy = featureAccessPolicies[feature];
  return async (context, next) => {
    const isRead = context.req.method === "GET";
    const scope = isRead ? policy.readScope : policy.writeScope;
    if (!context.get("principal").scopes.has(scope)) {
      throw missingScope(context.get("principal"), scope);
    }
    assertAgentMutationAllowed(context.get("principal").actorType, isRead, policy.mutationPolicy);
    if (!isRead) refuseWorkspaceAgentGeneralWrite(context.get("principal"), feature);
    await next();
  };
}

/**
 * The Tasks and Calendar agents hold their workspace's write scope only for their own tools: a
 * card the person answers, or a recorded change with Undo. Those run through the agent's own
 * routes and services; on its exact grant the general mutations of its workspace are refused, so
 * it cannot add, change, cancel or delete around the yes/no cards.
 */
export function refuseWorkspaceAgentGeneralWrite(
  principal: AppEnv["Variables"]["principal"],
  feature: FeatureAccessPolicyId,
): void {
  if (principal.actorType !== "agent") return;
  const scopes = [...principal.scopes];
  if (feature === "tasks" && isTasksHostScopeSet(scopes))
    throw new AppError(
      "forbidden",
      "The Tasks agent changes tasks only through its own cards and close-outs.",
    );
  if (feature === "calendar" && isCalendarHostScopeSet(scopes))
    throw new AppError(
      "forbidden",
      "The Calendar agent changes Calendar only through its own events and conflict cards.",
    );
}

/** Enforce the product's policy distinction without coupling domain contracts to Hono. */
export function assertAgentMutationAllowed(
  actorType: AppEnv["Variables"]["principal"]["actorType"],
  isRead: boolean,
  mutationPolicy: AgentMutationPolicy,
): void {
  if (!isRead && actorType === "agent" && mutationPolicy !== "approved_rule") {
    throw new AppError("forbidden", "This action requires interactive approval.");
  }
}

/**
 * The person, or an agent they are directing that holds every scope given. The person's own access
 * is checked where it always was, so this adds a rule for agents only. nohmi's scheduled agents
 * hold exact grants for their own tools and are refused.
 */
export function personOrDirectedAgent(...needed: AccessScope[]): MiddlewareHandler<AppEnv> {
  return async (context, next) => {
    assertDirectedAgent(context.get("principal"), needed);
    await next();
  };
}

export function assertDirectedAgent(
  principal: AppEnv["Variables"]["principal"],
  needed: readonly AccessScope[],
): void {
  if (principal.actorType === "user") return;
  if (
    principal.actorType !== "agent" ||
    principal.scheduled ||
    isScheduledAgentScopeSet([...principal.scopes])
  )
    throw new AppError("forbidden", "This operation requires an interactive user session.");
  const missing = needed.find((scope) => !principal.scopes.has(scope));
  if (missing) throw missingScope(principal, missing);
}

export const requireHuman: MiddlewareHandler<AppEnv> = async (context, next) => {
  if (context.get("principal").actorType !== "user") {
    throw new AppError("forbidden", "This operation requires an interactive user session.");
  }
  await next();
};
