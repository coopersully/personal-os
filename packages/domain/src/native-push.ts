import { z } from "zod";
import type { ConnectionProblem } from "./connection-problem.js";

export const nativePushDeviceInputSchema = z
  .object({
    installationId: z.uuid(),
    token: z.string().regex(/^[a-fA-F0-9]{64,512}$/),
    environment: z.enum(["sandbox", "production"]),
    financeEnabled: z.boolean(),
    mailEnabled: z.boolean().optional(),
    /** A 256-bit key made on the iPhone, so an alert can carry who wrote without Apple reading it. */
    alertKey: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();
export type NativePushDeviceInput = z.infer<typeof nativePushDeviceInputSchema>;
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
    | "today";
  detail?: NativePushEventDetail;
  /** The one broken connection an alert was about, for the page that repairs it. */
  connection?: NativePushConnection;
  audience: string;
};
