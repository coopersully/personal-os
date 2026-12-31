import { z } from "zod";
import { idSchema, isoDateTimeSchema, timeZoneSchema } from "./common.js";
import { weatherLocationSchema } from "./weather.js";

/** A durable place used as the user's home and location-aware fallback. */
export const homeLocationSchema = weatherLocationSchema;
export type HomeLocation = z.infer<typeof homeLocationSchema>;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const emailAddressSchema = z.email().transform((value) => value.toLowerCase());

export const invitationCodeSchema = z
  .string()
  .trim()
  .length(8)
  .regex(/^[A-Z0-9]{8}$/i, "Use the eight letters and numbers from your invitation.")
  .transform((value) => value.toUpperCase());

export const validateInvitationInputSchema = z.object({
  inviteCode: invitationCodeSchema,
});
export type ValidateInvitationInput = z.infer<typeof validateInvitationInputSchema>;

export const invitationValidationSchema = z.object({
  valid: z.boolean(),
  waitlist: z.object({ email: emailAddressSchema, displayName: z.string() }).optional(),
});
export type InvitationValidation = z.infer<typeof invitationValidationSchema>;

export const passwordSchema = z
  .string()
  // Match existing credentials, passwordRequirementState and native form length limits.
  .refine((value) => passwordRequirementState(value).length, {
    message: `Use between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`,
  })
  .regex(/[a-z]/, "Include a lowercase letter.")
  .regex(/[A-Z]/, "Include an uppercase letter.")
  .regex(/[0-9]/, "Include a number.")
  .regex(/[^A-Za-z0-9\s]/, "Include a symbol.");

export function passwordRequirementState(password: string) {
  return {
    length: password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH,
    mixedCase: /[a-z]/.test(password) && /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[^A-Za-z0-9\s]/.test(password),
  };
}

export const registerInputSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: emailAddressSchema,
  inviteCode: invitationCodeSchema.optional(),
  phoneChallenge: z.string().min(1).max(2048).optional(),
  phoneCode: z
    .string()
    .regex(/^\d{4,10}$/)
    .optional(),
  password: passwordSchema,
  planningTimezone: timeZoneSchema.default("UTC"),
});
export type RegisterInput = z.infer<typeof registerInputSchema>;

export const loginInputSchema = z.object({
  email: emailAddressSchema,
  password: z
    .string()
    .min(1)
    .max(PASSWORD_MAX_LENGTH)
    .refine((value) => value.length <= PASSWORD_MAX_LENGTH, "Password exceeds the length limit."),
});
export type LoginInput = z.infer<typeof loginInputSchema>;

export const themeSchema = z.enum(["system", "light", "dark"]);
export type Theme = z.infer<typeof themeSchema>;

export const accountSetupStatusSchema = z.enum([
  "not_started",
  "in_progress",
  "dismissed",
  "complete",
]);
export type AccountSetupStatus = z.infer<typeof accountSetupStatusSchema>;

export const accountSetupStepSchema = z.enum([
  "welcome",
  "workspaces",
  "verify_email",
  "google",
  "icloud",
  "finances",
  "ready",
]);
export type AccountSetupStep = z.infer<typeof accountSetupStepSchema>;

export const accountSetupWorkspaceSchema = z.enum(["calendar", "tasks", "mail", "finances"]);
export type AccountSetupWorkspace = z.infer<typeof accountSetupWorkspaceSchema>;

// Account authority is independent of the person's editable setup preferences.
const workspaceGrantsSchema = z
  .array(accountSetupWorkspaceSchema)
  .max(accountSetupWorkspaceSchema.options.length)
  .refine((items) => new Set(items).size === items.length, "Workspace grants must be unique.");

/** Whether these grants open every workspace, and with them Today, Memory and the other shared pages. */
export function hasFullAccess(workspaces: readonly AccountSetupWorkspace[] | undefined): boolean {
  // Servers from before per-person access omit the grants; those accounts have every workspace.
  return (
    workspaces === undefined ||
    accountSetupWorkspaceSchema.options.every((workspace) => workspaces.includes(workspace))
  );
}

/** The scopes an account limited to these workspaces may hold or grant to an agent. */
export function workspaceScopes<Scope extends string>(
  scopes: Iterable<Scope>,
  workspaces: readonly AccountSetupWorkspace[],
): Scope[] {
  return [...scopes].filter(
    (scope) => hasFullAccess(workspaces) || workspaces.some((item) => scope.startsWith(`${item}:`)),
  );
}

export const accountEntitlementsSchema = z.object({
  userId: idSchema,
  revision: z.int().positive(),
  workspaces: workspaceGrantsSchema,
});
export type AccountEntitlements = z.infer<typeof accountEntitlementsSchema>;

export const accountSetupStateSchema = z.object({
  completedAt: isoDateTimeSchema.nullable(),
  currentStep: accountSetupStepSchema,
  dismissedAt: isoDateTimeSchema.nullable(),
  selectedWorkspaces: z.array(accountSetupWorkspaceSchema),
  startedAt: isoDateTimeSchema.nullable(),
  status: accountSetupStatusSchema,
});
export type AccountSetupState = z.infer<typeof accountSetupStateSchema>;

export const updateAccountSetupInputSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("progress"),
    currentStep: accountSetupStepSchema,
    selectedWorkspaces: z.array(accountSetupWorkspaceSchema).optional(),
  }),
  z.object({
    action: z.literal("preferences"),
    selectedWorkspaces: z.array(accountSetupWorkspaceSchema),
  }),
  z.object({ action: z.literal("dismiss") }),
  z.object({ action: z.literal("complete") }),
]);
export type UpdateAccountSetupInput = z.infer<typeof updateAccountSetupInputSchema>;

export const requestPasswordResetInputSchema = z.object({
  email: emailAddressSchema,
});
export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetInputSchema>;

/** What a person types to delete their account. Capitals and stray spaces are not a mistake. */
export const DELETE_ACCOUNT_CONFIRMATION = "delete my account";
export const deleteAccountInputSchema = z.object({
  confirmation: z
    .string()
    .max(100)
    .refine((value) => value.trim().toLowerCase() === DELETE_ACCOUNT_CONFIRMATION, {
      message: `Type “${DELETE_ACCOUNT_CONFIRMATION}” to confirm.`,
    }),
  password: loginInputSchema.shape.password,
});
export type DeleteAccountInput = z.infer<typeof deleteAccountInputSchema>;

export const resetPasswordInputSchema = z.object({
  /** Also ends every agent's access and personal token. */
  disconnectAgents: z.boolean().default(false),
  password: passwordSchema,
  token: z.string().min(1).max(256),
});
export type ResetPasswordInput = z.input<typeof resetPasswordInputSchema>;

export const confirmEmailVerificationInputSchema = z.object({
  token: z.string().min(1).max(256),
});
export type ConfirmEmailVerificationInput = z.infer<typeof confirmEmailVerificationInputSchema>;

/** The six digits in the confirmation email. People paste them with spaces. */
export const confirmEmailCodeInputSchema = z.object({
  code: z
    .string()
    .max(32)
    .transform((code) => code.replace(/\s/g, ""))
    .pipe(z.string().regex(/^[0-9]{6}$/, "Enter the six digits from the email.")),
});
export type ConfirmEmailCodeInput = z.input<typeof confirmEmailCodeInputSchema>;

const invitationExpiryRule = "Choose from 1 to 90 days before the invitation expires.";
export const createInvitationInputSchema = z.strictObject({
  workspaces: workspaceGrantsSchema.optional(),
  email: emailAddressSchema.optional(),
  expiresInDays: z
    .int(invitationExpiryRule)
    .min(1, invitationExpiryRule)
    .max(90, invitationExpiryRule)
    .default(14),
});
export type CreateInvitationInput = z.infer<typeof createInvitationInputSchema>;

export const invitationSchema = z.object({
  createdAt: isoDateTimeSchema,
  email: z.email().nullable(),
  expiresAt: isoDateTimeSchema,
  id: idSchema,
  redeemedAt: isoDateTimeSchema.nullable(),
  /** What the invited account can open. Older servers omit it. */
  workspaces: workspaceGrantsSchema.optional(),
});
export type Invitation = z.infer<typeof invitationSchema>;

export const userSchema = z
  .object({
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    canManageInvitations: z.boolean().optional(),
    // Cache invalidation only. Older servers omit the revision.
    entitlementRevision: accountEntitlementsSchema.shape.revision.optional(),
    /** The workspaces this account can open, set by its invitation. The API enforces them. */
    workspaces: workspaceGrantsSchema.optional(),
    id: idSchema,
    displayName: z.string(),
    email: z.email(),
    theme: themeSchema,
    emailVerified: z.boolean(),
    setup: accountSetupStateSchema,
    planningTimezone: timeZoneSchema,
    homeLocation: homeLocationSchema.nullable().default(null),
    workdayEndMinute: z
      .int()
      .min(1)
      .max(24 * 60),
    workdayStartMinute: z
      .int()
      .min(0)
      .max(24 * 60 - 1),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .refine((user) => user.workdayStartMinute < user.workdayEndMinute, {
    message: "Workday end must be after the start.",
  });
export type User = z.infer<typeof userSchema>;

export const updateUserInputSchema = z
  .object({
    accentColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    displayName: z
      .string()
      .trim()
      .min(1, "Enter your name.")
      .max(80, "Use 80 characters or fewer for your name.")
      .optional(),
    email: emailAddressSchema.optional(),
    /** Needed when `email` differs from the account's. */
    currentPassword: z
      .string()
      .min(1, "Enter your password to change your email.")
      .max(PASSWORD_MAX_LENGTH)
      .optional(),
    theme: themeSchema.optional(),
    planningTimezone: timeZoneSchema.optional(),
    homeLocation: homeLocationSchema.nullable().optional(),
    workdayEndMinute: z
      .int()
      .min(1)
      .max(24 * 60)
      .optional(),
    workdayStartMinute: z
      .int()
      .min(0)
      .max(24 * 60 - 1)
      .optional(),
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    message: "Provide at least one account setting to update.",
  });
export type UpdateUserInput = z.infer<typeof updateUserInputSchema>;

export const accessScopeSchema = z.enum([
  "knowledge:read",
  "knowledge:write",
  "reminders:read",
  "reminders:write",
  "tasks:read",
  "tasks:write",
  "tasks:execute",
  "calendar:read",
  "calendar:write",
  "calendar:execute",
  "mail:read",
  "mail:write",
  "mail:execute",
  "goals:read",
  "goals:write",
  "notes:read",
  "notes:write",
  "tracking:read",
  "tracking:write",
  "today:read",
  "today:delegate",
  "today:publish",
  "automations:read",
  "automations:write",
  "audit:read",
  "finances:read",
  "finances:write",
  "finances:execute",
  "finances:maintain",
  "bookmarks:read",
  "storage:read",
  "storage:write",
  "texting:read",
  "texting:write",
  "texting:execute",
]);
export type AccessScope = z.infer<typeof accessScopeSchema>;

/** Credential inventory only. Partial access never implies a whole scope for older clients. */
export type CredentialPermissions = {
  scopes: AccessScope[];
  limitedAccess?: {
    grantedScopes: AccessScope[];
    available: "finance_upkeep_read" | "none";
  };
};

export const createAccessTokenInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scopes: z
      .array(accessScopeSchema)
      .min(1)
      .transform((values) => [...new Set(values)]),
    expiresAt: isoDateTimeSchema.optional(),
  })
  .superRefine((input, context) => {
    if (input.scopes.includes("texting:write") && !input.scopes.includes("texting:read")) {
      context.addIssue({
        code: "custom",
        message: "The texting:write scope requires texting:read.",
        path: ["scopes"],
      });
    }
    // Every memory save also reads, so a write-only memory grant could never be used.
    if (input.scopes.includes("knowledge:write") && !input.scopes.includes("knowledge:read")) {
      context.addIssue({
        code: "custom",
        message: "The knowledge:write scope requires knowledge:read.",
        path: ["scopes"],
      });
    }
  });
export type CreateAccessTokenInput = z.infer<typeof createAccessTokenInputSchema>;
