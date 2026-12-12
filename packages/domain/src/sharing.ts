import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";

/** Most people one shared Project holds, its owner included. */
export const sharedProjectMemberLimit = 8;
/** How long an invite link or a direct invite stays open. */
export const projectInviteLifetimeDays = 7;

export const personSchema = z.object({
  displayName: z.string(),
  userId: idSchema,
});
export type Person = z.infer<typeof personSchema>;

export const sharedProjectMemberSchema = personSchema.extend({
  joinedAt: isoDateTimeSchema,
  role: z.enum(["owner", "member"]),
});
export type SharedProjectMember = z.infer<typeof sharedProjectMemberSchema>;

export const sharedProjectSchema = z.object({
  access: z.enum(["owner", "member"]),
  assignedToMeCount: z.number().int().min(0),
  id: idSchema,
  listId: idSchema,
  members: z.array(sharedProjectMemberSchema),
  name: z.string(),
  notes: z.string().nullable(),
  openTaskCount: z.number().int().min(0),
  owner: personSchema,
  targetDate: z.string().nullable(),
});
export type SharedProject = z.infer<typeof sharedProjectSchema>;

export const friendSchema = personSchema.extend({
  sharedProjects: z.array(z.object({ id: idSchema, name: z.string() })),
  since: isoDateTimeSchema,
});
export type Friend = z.infer<typeof friendSchema>;

export const projectInviteSchema = z.object({
  expiresAt: isoDateTimeSchema,
  id: idSchema,
  invitedBy: personSchema,
  members: z.array(personSchema),
  openTaskCount: z.number().int().min(0),
  projectId: idSchema,
  projectName: z.string(),
});
export type ProjectInvite = z.infer<typeof projectInviteSchema>;

export const projectInviteLinkSchema = z.object({
  expiresAt: isoDateTimeSchema,
  id: idSchema,
  token: z.string(),
});
export type ProjectInviteLink = z.infer<typeof projectInviteLinkSchema>;

const inviteTokenSchema = z.string().trim().min(20).max(200);

export const inviteFriendInputSchema = z.object({ friendUserId: idSchema }).strict();
export type InviteFriendInput = z.infer<typeof inviteFriendInputSchema>;

export const inviteTokenInputSchema = z.object({ token: inviteTokenSchema }).strict();
export type InviteTokenInput = z.infer<typeof inviteTokenInputSchema>;

export const removeMemberInputSchema = z.object({ memberUserId: idSchema }).strict();
export type RemoveMemberInput = z.infer<typeof removeMemberInputSchema>;

export const assignTaskInputSchema = z
  .object({
    assigneeUserId: idSchema.nullable(),
    expectedRevision: z.number().int().positive().optional(),
  })
  .strict();
export type AssignTaskInput = z.infer<typeof assignTaskInputSchema>;
