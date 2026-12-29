import {
  confirmEmailCodeInputSchema,
  confirmEmailVerificationInputSchema,
  createAccessTokenInputSchema,
  createInvitationInputSchema,
  deleteAccountInputSchema,
  loginInputSchema,
  registerInputSchema,
  requestPasswordResetInputSchema,
  resetPasswordInputSchema,
  updateAccountSetupInputSchema,
  updateUserInputSchema,
  validateInvitationInputSchema,
} from "@personal-os/domain";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { createAccountDeletionService } from "../auth/account-deletion-service.js";
import type { createAccountEmails } from "../auth/account-emails.js";
import {
  invitationPhoneInput,
  type invitationPhoneVerification,
} from "../auth/invitation-phone.js";
import type { createAuthService } from "../auth/service.js";
import { transactionalEmail } from "../auth/transactional-email.js";
import type { createEmailDelivery } from "../email-delivery.js";
import { AppError } from "../errors.js";
import { createFixedWindowRateLimiter } from "../rate-limit.js";
import { hashToken } from "../security.js";
import type { AppDependencies, AppEnv } from "../types.js";
import { parseBody, requestMetadata, requestSource, requireHuman } from "./support.js";

type SharedOptions = {
  app: Hono<AppEnv>;
  accountEmails: ReturnType<typeof createAccountEmails>;
  auth: ReturnType<typeof createAuthService>;
  now: () => Date;
};

/** Signing up, signing in and getting back in. Nobody is signed in yet. */
export function registerSignInRoutes({
  app,
  accountEmails,
  auth,
  config,
  invitePhone,
  now,
}: SharedOptions & {
  config: AppDependencies["config"];
  invitePhone: ReturnType<typeof invitationPhoneVerification>;
}) {
  // Anyone can type an address here. Each network gets a few reset emails for it, so nobody else
  // can use up the owner's, and the wider limit bounds what one inbox can be sent in all.
  const recoveryNetworkRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 5,
    now: () => now().getTime(),
    windowMs: 15 * 60_000,
  });
  const recoveryEmailRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 15,
    now: () => now().getTime(),
    windowMs: 15 * 60_000,
  });
  // Wrong passwords for one address, however many networks they come from.
  const wrongPasswordRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 30,
    now: () => now().getTime(),
    windowMs: 60 * 60_000,
  });
  app.post("/v1/auth/register", async (context) => {
    const input = await parseBody(context, registerInputSchema);
    const details = input.inviteCode ? await auth.invitationDetails(input.inviteCode) : undefined;
    let verified: { phone: string; key: string } | undefined;
    if (details?.waitlist && input.inviteCode) {
      if (details.waitlist.email !== input.email || !input.phoneCode || !input.phoneChallenge)
        throw new AppError("forbidden", "Verify your phone to redeem this invitation.");
      verified = {
        phone: await invitePhone.confirm(input.inviteCode, input.phoneChallenge, input.phoneCode),
        key: config.encryptionKey,
      };
    }
    const result = await auth.register(
      input,
      requestMetadata(context, config.trustProxy),
      verified,
    );
    if (!result.user.emailVerified)
      await accountEmails.sendVerificationAfterSave(context, result.user);
    setSessionCookie(context, config, result.token, result.expiresAt);
    return context.json({ sessionToken: result.token, user: result.user }, 201);
  });
  app.post("/v1/auth/invitations/validate", async (context) => {
    const { inviteCode } = await parseBody(context, validateInvitationInputSchema);
    context.header("Cache-Control", "no-store");
    return context.json(await auth.invitationDetails(inviteCode));
  });
  app.post("/v1/auth/invitations/phone", async (context) => {
    const { inviteCode, phone } = await parseBody(context, invitationPhoneInput);
    const invite = await auth.invitationDetails(inviteCode);
    if (!invite.waitlist)
      throw new AppError("forbidden", "A current waitlist invitation is required.");
    context.header("Cache-Control", "no-store");
    return context.json({ challenge: await invitePhone.start(inviteCode, phone) });
  });
  app.post("/v1/auth/login", async (context) => {
    const input = await parseBody(context, loginInputSchema);
    // Counted for any address typed, so a refusal doesn't say whether it has an account.
    const account = hashToken(input.email);
    const limit = wrongPasswordRateLimiter.check(account);
    // Guessing on purpose must not lock the owner out where they already use nohmi. Elsewhere,
    // resetting the password opens it again.
    if (
      !limit.allowed &&
      !(await auth.signedInFrom(input.email, requestSource(context, config.trustProxy)))
    ) {
      context.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(
        "rate_limited",
        "Too many wrong passwords. Reset your password, or try again in an hour.",
      );
    }
    const result = await auth.login(input, requestMetadata(context, config.trustProxy));
    if (limit.allowed) wrongPasswordRateLimiter.refund(account);
    setSessionCookie(context, config, result.token, result.expiresAt);
    return context.json({ sessionToken: result.token, user: result.user });
  });
  app.post("/v1/auth/recovery", async (context) => {
    const input = await parseBody(context, requestPasswordResetInputSchema);
    // Counted before looking for an account, so a refusal doesn't say whether there is one.
    const address = hashToken(input.email);
    const network = recoveryNetworkRateLimiter.check(
      `${address}:${requestSource(context, config.trustProxy)}`,
    );
    const limit = network.allowed ? recoveryEmailRateLimiter.check(address) : network;
    if (!limit.allowed) {
      context.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError("rate_limited", "Too many reset emails. Try again in a few minutes.");
    }
    await accountEmails.requestPasswordReset(input.email);
    // Not awaited: waiting only when there is an account would show that there is one.
    void accountEmails.sendQueued();
    return context.body(null, 204);
  });
  app.post("/v1/auth/password-reset", async (context) => {
    const input = await parseBody(context, resetPasswordInputSchema);
    const address = await auth.resetPassword(input.token, input.password, input.disconnectAgents);
    wrongPasswordRateLimiter.clear(hashToken(address));
    return context.body(null, 204);
  });
  app.post("/v1/auth/email-verification/confirm", async (context) => {
    const input = await parseBody(context, confirmEmailVerificationInputSchema);
    return context.json({ user: await auth.verifyEmail(input.token) });
  });
}

/** A signed-in person's account, sessions, access tokens and invitations. */
export function registerAccountRoutes({
  app,
  accountDeletion,
  accountEmails,
  auth,
  dependencies,
  email,
  now,
}: SharedOptions & {
  accountDeletion: ReturnType<typeof createAccountDeletionService>;
  dependencies: Pick<AppDependencies, "config" | "email">;
  email: ReturnType<typeof createEmailDelivery>;
}) {
  const { config } = dependencies;
  // A signed-in person types the address these go to; bound how many one account can send.
  const confirmationEmailRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 5,
    now: () => now().getTime(),
    windowMs: 15 * 60_000,
  });
  // Six digits can be guessed, and a new email never buys more tries.
  const emailCodeRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 5,
    now: () => now().getTime(),
    windowMs: 30 * 60_000,
  });
  function clearSessionCookie(context: Context<AppEnv>) {
    setCookie(context, config.sessionCookieName, "", {
      httpOnly: true,
      maxAge: 0,
      path: "/",
      sameSite: "Lax",
      secure: config.production,
    });
  }
  app.post("/v1/auth/logout", async (context) => {
    const authorization = context.req.header("authorization");
    const token = authorization?.startsWith("Session ")
      ? authorization.slice(8)
      : getCookie(context, config.sessionCookieName);
    if (token) {
      await auth.revokeSessionToken(token);
    }
    clearSessionCookie(context);
    return context.body(null, 204);
  });
  app.get("/v1/me", async (context) =>
    context.json({ user: await auth.getUser(context.get("principal").userId) }),
  );
  function limitConfirmationEmail(context: Context<AppEnv>) {
    const result = confirmationEmailRateLimiter.check(context.get("principal").userId);
    if (result.allowed) return;
    context.header("retry-after", String(result.retryAfterSeconds));
    throw new AppError("rate_limited", "Too many confirmation emails. Try again in a few minutes.");
  }
  app.patch("/v1/me", requireHuman, async (context) => {
    const input = await parseBody(context, updateUserInputSchema);
    if (input.email !== undefined) limitConfirmationEmail(context);
    const user = await auth.updateUser(context.get("principal").userId, input);
    if (input.email !== undefined) {
      void accountEmails.sendQueued();
      await accountEmails.sendVerificationAfterSave(context, user);
    }
    return context.json({ user });
  });
  app.post("/v1/me/delete", async (context) => {
    await accountDeletion.deleteAccount(
      context.get("principal").userId,
      await parseBody(context, deleteAccountInputSchema),
    );
    clearSessionCookie(context);
    return context.body(null, 204);
  });
  app.patch("/v1/setup", async (context) =>
    context.json({
      user: await auth.updateAccountSetup(
        context.get("principal").userId,
        await parseBody(context, updateAccountSetupInputSchema),
      ),
    }),
  );
  app.post("/v1/auth/email-verification", async (context) => {
    limitConfirmationEmail(context);
    const user = await auth.getUser(context.get("principal").userId);
    await accountEmails.sendVerification(user.email, user.id);
    return context.body(null, 204);
  });
  app.post("/v1/auth/email-verification/code", async (context) => {
    const { userId } = context.get("principal");
    const { code } = await parseBody(context, confirmEmailCodeInputSchema);
    const result = emailCodeRateLimiter.check(userId);
    if (!result.allowed) {
      context.header("retry-after", String(result.retryAfterSeconds));
      throw new AppError("rate_limited", "Too many tries. Open the link in the email instead.");
    }
    return context.json({ user: await auth.verifyEmailCode(userId, code, config.encryptionKey) });
  });

  const requireOwner: MiddlewareHandler<AppEnv> = async (context, next) => {
    if (!(await auth.isOwner(context.get("principal").userId))) {
      throw new AppError("forbidden", "Only workspace owners can manage invitations.");
    }
    await next();
  };
  app.get("/v1/invitations", requireOwner, async (context) =>
    context.json({ invitations: await auth.listInvitations() }),
  );
  app.post("/v1/invitations", requireOwner, async (context) => {
    const invitation = await auth.createInvitation(
      context.get("principal").userId,
      await parseBody(context, createInvitationInputSchema),
    );
    try {
      if (invitation.email && (await auth.invitationDetails(invitation.code)).waitlist) {
        if (!dependencies.email && !(config.emailFrom && config.resendApiKey))
          throw new AppError("service_unavailable", "Invitation email is unavailable.");
        await email.send(
          transactionalEmail(config.appBaseUrl, invitation.email, {
            kind: "invitation",
            code: invitation.code,
            expiresAt: invitation.expiresAt,
          }),
        );
      }
    } catch (error) {
      await auth.revokeUndeliveredInvitation(invitation.id);
      throw error;
    }
    return context.json({ invitation }, 201);
  });

  app.get("/v1/sessions", async (context) => {
    const authorization = context.req.header("authorization");
    const token = authorization?.startsWith("Session ")
      ? authorization.slice(8)
      : getCookie(context, config.sessionCookieName);
    return context.json({
      sessions: await auth.listSessions(context.get("principal").userId, token),
    });
  });
  app.delete("/v1/sessions/:id", async (context) => {
    await auth.revokeSession(context.get("principal").userId, context.req.param("id"));
    return context.body(null, 204);
  });
  app.get("/v1/access-tokens", async (context) =>
    context.json({ tokens: await auth.listAccessTokens(context.get("principal").userId) }),
  );
  app.post("/v1/access-tokens", async (context) => {
    const token = await auth.createAccessToken(
      context.get("principal").userId,
      await parseBody(context, createAccessTokenInputSchema),
      context.get("principal").sessionId,
    );
    return context.json({ token }, 201);
  });
  app.delete("/v1/access-tokens/:id", async (context) => {
    await auth.revokeAccessToken(context.get("principal").userId, context.req.param("id"));
    return context.body(null, 204);
  });
}

function setSessionCookie(
  context: Context,
  config: AppDependencies["config"],
  token: string,
  expiresAt: string,
): void {
  setCookie(context, config.sessionCookieName, token, {
    expires: new Date(expiresAt),
    httpOnly: true,
    path: "/",
    sameSite: "Lax",
    secure: config.production,
  });
}
