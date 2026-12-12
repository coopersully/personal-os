import { z } from "zod";
export const specialistWorkspaceSchema = z.enum(["finances", "mail", "calendar", "tasks"]);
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
