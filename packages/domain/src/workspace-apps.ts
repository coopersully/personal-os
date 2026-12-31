import { z } from "zod";

/** The workspaces that can also be on the iPhone as an app of their own. */
export const workspaceAppSchema = z.enum(["mail", "tasks", "calendar", "finances", "notes"]);
export type WorkspaceAppId = z.infer<typeof workspaceAppSchema>;

/** What each is called. Keep them in step with apps/mobile/scripts/workspace-apps.mjs. */
export const workspaceAppNames: Readonly<Record<WorkspaceAppId, string>> = {
  mail: "noMail",
  tasks: "noTasks",
  calendar: "noCalendar",
  finances: "noFinances",
  notes: "noNotes",
};

/** An address only that app answers, so nohmi can ask iOS whether it is there. */
export const workspaceAppScheme = (app: WorkspaceAppId) => `personal-os-${app}`;
