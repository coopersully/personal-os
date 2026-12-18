import { z } from "zod";
export const specialistWorkspaceSchema = z.enum(["finances", "mail", "calendar", "tasks"]);
export const coordinatorChannelsSchema = z
  .array(
    z.object({
      workspace: specialistWorkspaceSchema,
      messages: z
        .array(
          z.object({
            id: z.uuid(),
            authorKind: z.enum(["person", "agent"]),
            /** On agent messages: the agent the message speaks as, such as "mail". */
            author: z.string().optional(),
            /** On agent replies: which registered run answered, or null when unknown. */
            answeredBy: z.string().nullable().optional(),
            text: z.string().max(500),
            truncated: z.boolean(),
          }),
        )
        .max(8),
    }),
  )
  .max(4);
export type CoordinatorChannels = z.infer<typeof coordinatorChannelsSchema>;
export type SpecialistWorkspace = z.infer<typeof specialistWorkspaceSchema>;
export const specialistPromptSchema = z
  .object({ id: z.uuid(), prompt: z.string().trim().min(1).max(12000) })
  .strict();
export const specialistResultSchema = z
  .object({ lease: z.uuid(), answer: z.string().trim().min(1).max(12000) })
  .strict();
export type SpecialistRequest = {
  id: string;
  workspace: SpecialistWorkspace;
  prompt: string;
  answer: string | null;
  status: "queued" | "processing" | "answered";
  createdAt: string;
  answeredAt: string | null;
};
