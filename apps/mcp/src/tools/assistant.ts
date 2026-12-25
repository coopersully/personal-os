import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  assistantDomainSchema,
  assistantSetupStepIdSchema,
  domainPreferenceValueSchema,
  idSchema,
  isoDateTimeSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

export const assistantDomain = assistantDomainSchema;
const id = idSchema.describe("nohmi object identifier");
const isoDateTime = isoDateTimeSchema;
const preferenceValue = domainPreferenceValueSchema;

/** Shared setup and attention tools; domain APIs remain the authority. */
export function registerAssistantTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "get_nohmi_setup",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        "Start or continue nohmi setup. Call this immediately after connecting and again after saving or approving guidance. It returns the current semantic step, evidence, domain-specific instructions, required tools, and human approval boundary. No separately installed skill is required.",
      inputSchema: z.object({
        domain: assistantDomain
          .optional()
          .describe("nohmi domain to set up. Omit to begin with Mail."),
        stepId: assistantSetupStepIdSchema
          .optional()
          .describe("Optional semantic step to inspect without changing setup state."),
      }),
      title: "Start or continue nohmi setup",
    },
    async (input) => apiResult(() => api.getPersonalOsSetup(input)),
  );

  server.registerTool(
    "get_agent_setup_status",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        "Compatibility status view for nohmi domains and profiles. Prefer get_nohmi_setup for the current step and self-contained setup instructions.",
      inputSchema: z.object({}),
      title: "Get nohmi agent setup status",
    },
    async () => apiResult(() => api.getAssistantSetupStatus()),
  );

  server.registerTool(
    "get_domain_profile",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        "Read one nohmi domain profile and its status. Active profiles are operative guidance; draft profiles are unapproved proposals and must not be treated as operating instructions.",
      inputSchema: z.object({ domain: assistantDomain }),
      title: "Get nohmi domain profile",
    },
    async ({ domain }) => apiResult(() => api.getDomainProfile(domain)),
  );

  server.registerTool(
    "save_domain_profile",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Create or revise one domain preference profile after a short user interview. Save a draft first, preserve user wording, and use expectedVersion when updating. An update keeps the saved categories, instructions, preferences and sourceContexts you leave out; send an empty value to clear one. status defaults to draft, also on an update, and a saved draft is not approval. Activating Finance guidance requires finances:write, finances:execute and enabled review bypass; domain-specific API validation of source ownership, connectivity, activation authority, and preferences is authoritative.",
      inputSchema: z.object({
        categories: z
          .array(
            z.object({
              description: z.string().min(1).max(1_000),
              examples: z.array(z.string().min(1).max(500)).max(20).default([]),
              key: z.string().regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/),
              label: z.string().min(1).max(120),
            }),
          )
          .max(50)
          .optional(),
        domain: assistantDomain,
        expectedVersion: z.number().int().positive().optional(),
        instructions: z.array(z.string().min(1).max(1_000)).max(100).optional(),
        objective: z.string().min(1).max(1_000),
        preferences: z.record(z.string().min(1).max(100), preferenceValue).optional(),
        sourceContexts: z
          .array(
            z.object({
              notes: z.string().max(2_000).nullable().default(null),
              purpose: z.string().min(1).max(500),
              sourceId: z.string().min(1).max(200),
              sourceLabel: z.string().min(1).max(200),
            }),
          )
          .max(50)
          .optional(),
        status: z.enum(["draft", "active"]).default("draft"),
        summary: z.string().min(1).max(4_000),
      }),
      title: "Save nohmi domain profile",
    },
    async (input) =>
      apiResult(async () => {
        // The API replaces the whole profile, so an update carries over the parts left out.
        const saved =
          input.expectedVersion === undefined ? null : await api.getDomainProfile(input.domain);
        return api.upsertDomainProfile({
          ...input,
          categories: input.categories ?? saved?.categories ?? [],
          instructions: input.instructions ?? saved?.instructions ?? [],
          preferences: input.preferences ?? saved?.preferences ?? {},
          sourceContexts: input.sourceContexts ?? saved?.sourceContexts ?? [],
        });
      }),
  );

  server.registerTool(
    "list_attention_items",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        "List open, resolved, or dismissed important items, upcoming commitments, follow-ups, and run summaries for one domain. Returns total and nextOffset; pass nextOffset back until it is null to see every item.",
      inputSchema: z.object({
        domain: assistantDomain,
        limit: z.number().int().min(1).max(100).default(50),
        offset: z.number().int().min(0).default(0),
        status: z.enum(["open", "resolved", "dismissed"]).default("open"),
      }),
      title: "List nohmi attention items",
    },
    async (input) => apiResult(() => api.listAttentionItemPage(input)),
  );

  server.registerTool(
    "create_attention_item",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Record an intentionally unlinked generic note in one domain. For Mail conversations, Calendar events, Reminders, or Finance transactions, use the domain-owned attention tool so nohmi can validate ownership and derive provenance.",
      inputSchema: z.object({
        domain: assistantDomain,
        expiresAt: isoDateTime.nullable().default(null),
        importance: z.enum(["low", "normal", "high", "critical"]).default("normal"),
        kind: z.enum(["important", "upcoming", "follow_up", "run_summary"]),
        occursAt: isoDateTime.nullable().default(null),
        summary: z.string().min(1).max(4_000),
        title: z.string().min(1).max(240),
      }),
      title: "Create nohmi attention item",
    },
    async (input) =>
      apiResult(() =>
        api.createAttentionItem({
          ...input,
          relatedEntityId: null,
          relatedEntityType: null,
          source: null,
        }),
      ),
  );

  server.registerTool(
    "update_attention_item",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Resolve, dismiss, or reopen one nohmi attention item using the version returned by list_attention_items. If another workflow refreshed it first, nohmi returns a conflict with the current version.",
      inputSchema: z.object({
        domain: assistantDomain,
        id,
        expectedVersion: z.number().int().positive(),
        status: z.enum(["open", "resolved", "dismissed"]),
      }),
      title: "Update nohmi attention item",
    },
    async ({ domain, expectedVersion, id: itemId, status }) =>
      apiResult(() => api.updateAttentionItem(domain, itemId, { expectedVersion, status })),
  );
}
