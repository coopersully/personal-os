import { z } from "zod";
import { workspaceSchema } from "./workspace-settings.js";

/** Notes has no agent and no settings of its own, but its pages are found like everything else. */
export const searchableWorkspaceSchema = z.enum([...workspaceSchema.options, "notes"]);
export type SearchableWorkspace = z.infer<typeof searchableWorkspaceSchema>;
export const workspaceSearchQuerySchema = z.object({
  kind: z.enum(["all", "content", "reviews"]).default("all"),
  q: z.string().trim().min(1).max(200),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  includeArchived: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
});
export type WorkspaceSearchQuery = z.infer<typeof workspaceSearchQuerySchema>;
export type WorkspaceSearchResult = {
  id: string;
  kind: string;
  title: string;
  preview: string;
  href: string;
  state: string | null;
  /** When an event starts, for clients that show their own clock: its instant, or its date all day. */
  startsAt?: string | null;
};
export type WorkspaceSearchPage = {
  items: WorkspaceSearchResult[];
  nextOffset: number | null;
  /** `without_message_text`: a mail search that looked only at subjects, people and previews. */
  coverage: "synced" | "without_message_text";
  unavailable?: Array<"reviews">;
};
