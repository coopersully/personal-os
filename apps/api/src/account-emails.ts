import { randomUUID } from "node:crypto";
import type { Context } from "hono";
import { createAccountEmailService } from "./account-email-service.js";
import type { createAuthService } from "./auth-service.js";
import type { createEmailDelivery } from "./email-delivery.js";
import type { AppDependencies, AppEnv } from "./types.js";

type AccountEmailOptions = {
  appBaseUrl: string;
  auth: ReturnType<typeof createAuthService>;
  db: AppDependencies["db"];
  email: ReturnType<typeof createEmailDelivery>;
  log: AppDependencies["log"] | undefined;
  now: () => Date;
};

/** What nohmi writes to a person about their account, and the queue that retries it. */
export function createAccountEmails({
  appBaseUrl,
  auth,
  db,
  email,
  log,
  now,
}: AccountEmailOptions) {
  const queue = createAccountEmailService({
    db,
    now,
    send: { email_changed: sendEmailChangedNotice, password_reset: sendPasswordReset },
  });

  async function sendVerification(emailAddress: string, userId: string): Promise<void> {
    const token = await auth.createEmailVerificationToken(userId, emailAddress);
    const url = `${appBaseUrl}/?verifyEmail=${encodeURIComponent(token)}`;
    await email.send({
      html: `<p>Confirm your email address for nohmi:</p><p><a href="${url}">Confirm email</a></p>`,
      subject: "Confirm your nohmi email",
      text: `Confirm your nohmi email: ${url}`,
      to: emailAddress,
    });
  }

  /**
   * For a change that is already committed: a new account has used up its invitation, and a new
   * address is the one that signs in. Reporting a failed delivery as a failed change would strand
   * the person, and setup and Profile can both send another email.
   */
  async function sendVerificationAfterSave(
    context: Context<AppEnv>,
    user: { email: string; id: string },
  ): Promise<void> {
    const startedAt = performance.now();
    try {
      await sendVerification(user.email, user.id);
    } catch {
      log?.({
        durationMs: Math.round(performance.now() - startedAt),
        event: "account_email_failed",
        method: context.req.method,
        path: context.req.path,
        requestId: context.get("requestId"),
        status: 503,
      });
    }
  }

  /** The per-minute job sends whatever this misses. */
  async function sendQueued(): Promise<void> {
    await queue.deliver().catch(() => {
      log?.({
        durationMs: 0,
        event: "account_email_failed",
        method: "SCHEDULER",
        path: "/internal/account-emails",
        requestId: randomUUID(),
        status: 503,
      });
    });
  }

  async function sendEmailChangedNotice(emailAddress: string): Promise<void> {
    const url = `${appBaseUrl}/support`;
    await email.send({
      html: `<p>The email for your nohmi account was changed, so this address no longer signs in.</p><p>If you didn’t do this, <a href="${url}">contact support</a> right away.</p>`,
      subject: "Your nohmi email was changed",
      text: `The email for your nohmi account was changed, so this address no longer signs in. If you didn’t do this, contact support right away: ${url}`,
      to: emailAddress,
    });
  }

  async function sendPasswordReset(emailAddress: string): Promise<void> {
    const reset = await auth.createPasswordResetToken(emailAddress);
    // The account moved to another address since the link was asked for.
    if (!reset) return;
    const { token } = reset;
    const url = `${appBaseUrl}/?resetPassword=${encodeURIComponent(token)}`;
    await email.send({
      html: `<p>Reset your nohmi password:</p><p><a href="${url}">Reset password</a></p>`,
      subject: "Reset your nohmi password",
      text: `Reset your nohmi password: ${url}`,
      to: emailAddress,
    });
  }

  return {
    deliver: queue.deliver,
    requestPasswordReset: queue.requestPasswordReset,
    sendQueued,
    sendVerification,
    sendVerificationAfterSave,
  };
}
