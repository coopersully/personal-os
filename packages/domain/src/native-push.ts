import { z } from "zod";
import type { ConnectionProblem } from "./connection-problem.js";
import { type WorkspaceAppId, workspaceAppSchema } from "./workspace-apps.js";

export const nativePushDeviceInputSchema = z
  .object({
    installationId: z.uuid(),
    token: z.string().regex(/^[a-fA-F0-9]{64,512}$/),
    environment: z.enum(["sandbox", "production"]),
    financeEnabled: z.boolean(),
    mailEnabled: z.boolean().optional(),
    tasksEnabled: z.boolean().optional(),
    /** Which workspace's own app this is; left out by nohmi itself. */
    app: workspaceAppSchema.optional(),
    /** nohmi's installation on the same iPhone, so an alert reaches one of the two, not both. */
    phoneId: z.uuid().optional(),
    /** A 256-bit key made on the iPhone, so an alert can carry who wrote without Apple reading it. */
    alertKey: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict()
  .refine(({ app, phoneId }) => !app === !phoneId, {
    message: "A workspace's own app says which iPhone it is on.",
    path: ["phoneId"],
  });
export type NativePushDeviceInput = z.infer<typeof nativePushDeviceInputSchema>;
/** nohmi reports which of its workspace apps iOS says are on this iPhone. */
export const nativePushPhoneInputSchema = z
  .object({ installed: z.array(workspaceAppSchema).max(workspaceAppSchema.options.length) })
  .strict();
export type NativePushPhoneInput = z.infer<typeof nativePushPhoneInputSchema>;
/** The apps on that iPhone that show their own alerts now, so nohmi leaves those to them. */
export type NativePushPhone = { apps: WorkspaceAppId[] };
export type NativePushDeviceRegistration = {
  installationId: string;
  financeEnabled: boolean;
  revision: number;
  status: "registered" | "disabled";
  audience: string;
};
export type NativePushEventDetail = {
  title: string;
  summary: string;
  status: string;
  webPath: string;
  webUrl: string;
};
export type NativePushConnection = {
  provider: ConnectionProblem["provider"];
  /** The connected account, or a finance account at the bank. */
  accountId: string;
  reconnect: boolean;
};
export type NativePushEventDestination = {
  threadId?: string;
  destination:
    | "mail_chat"
    | "mail_inbox"
    | "mail_summary"
    | "finance_chat"
    | "finance_attention"
    | "finance_activity"
    | "task"
    | "tasks"
    | "event"
    | "today";
  /** The record a due alert was about. */
  task?: { id: string; kind: "task" | "reminder" };
  /** The event an alert was about, and the occurrence of it. */
  event?: { id: string; startsAt: string };
  /** The one workspace whose decisions an alert was about. */
  decisions?: WorkspaceAppId;
  detail?: NativePushEventDetail;
  /** The one broken connection an alert was about, for the page that repairs it. */
  connection?: NativePushConnection;
  audience: string;
};
