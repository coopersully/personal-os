import { z } from "zod";

export const workRefSchema = z.strictObject({
  domain: z.enum(["finances", "texting", "mail", "tasks", "calendar"]),
  kind: z.string().min(1).max(100),
  id: z.uuid(),
});
export type WorkRef = z.infer<typeof workRefSchema>;
export const workVersionSchema = z.strictObject({
  ref: workRefSchema,
  revision: z.string().min(1).max(300),
});
export type WorkVersion = z.infer<typeof workVersionSchema>;
export const workHolderSchema = z.strictObject({
  actorId: z.uuid(),
  actorType: z.enum(["agent", "user"]),
  authorizationConnectionId: z.uuid().nullable(),
});
export const workClaimSchema = z.strictObject({
  id: z.uuid(),
  work: workVersionSchema,
  fence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  expiresAt: z.iso.datetime({ offset: true }),
  holder: workHolderSchema,
});
export type WorkClaim = z.infer<typeof workClaimSchema>;
export const workDispositionSchema = z.enum([
  "waiting_for_user",
  "awaiting_approval",
  "blocked",
  "failed",
  "completed",
]);
export type WorkDisposition = z.infer<typeof workDispositionSchema>;
export const workReceiptRefSchema = z.strictObject({
  operation: z.string().min(1).max(100),
  id: z.uuid(),
});
export type WorkReceiptRef = z.infer<typeof workReceiptRefSchema>;
export const claimWorkInputSchema = z.strictObject({
  work: workRefSchema,
  expectedRevision: z.string().min(1).max(300),
  mutationKey: z.uuid(),
});
export const workClaimActionSchema = z.strictObject({
  claimId: z.uuid(),
  work: workRefSchema,
  fence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  expectedRevision: z.string().min(1).max(300),
  mutationKey: z.uuid(),
});
export const recordWorkResultSchema = workClaimActionSchema
  .extend({
    disposition: workDispositionSchema,
    receiptRefs: z.array(workReceiptRefSchema).max(50),
    reason: z.string().min(1).max(1000).optional(),
  })
  .strict();
export type WorkSnapshot = WorkVersion & {
  state: "actionable" | "waiting" | "completed" | "uncertain";
};
export type WorkResult = {
  work: WorkVersion;
  disposition: WorkDisposition;
  receiptRefs: WorkReceiptRef[];
  reason?: string;
};
