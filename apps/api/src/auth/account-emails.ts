import { randomUUID } from "node:crypto";
import type { Context } from "hono";
import type { createEmailDelivery } from "../email-delivery.js";
import { emailCode, hashToken } from "../security.js";
import type { AppDependencies, AppEnv } from "../types.js";
import { createAccountEmailService } from "./account-email-service.js";
import type { createAuthService } from "./service.js";
import { transactionalEmail } from "./transactional-email.js";

type AccountEmailOptions = {
  appBaseUrl: string;
  auth: ReturnType<typeof createAuthService>;
  db: AppDependencies["db"];
  email: ReturnType<typeof createEmailDelivery>;
  encryptionKey: string;
  log: AppDependencies["log"] | undefined;
  now: () => Date;
};

/** What nohmi writes to a person about their account, and the queue that retries it. */
export function createAccountEmails({
  appBaseUrl,
  auth,
  db,
  email,
  encryptionKey,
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
    const code = emailCode(hashToken(token), encryptionKey);
    await email.send(
      transactionalEmail(appBaseUrl, emailAddress, { kind: "verification", code, token }),
    );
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
    await email.send(transactionalEmail(appBaseUrl, emailAddress, { kind: "email_changed" }));
  }

  async function sendPasswordReset(emailAddress: string): Promise<void> {
    const reset = await auth.createPasswordResetToken(emailAddress);
    // The account moved to another address since the link was asked for.
    if (!reset) return;
    await email.send(
      transactionalEmail(appBaseUrl, emailAddress, { kind: "password_reset", token: reset.token }),
    );
  }

  return {
    deliver: queue.deliver,
    requestPasswordReset: queue.requestPasswordReset,
    sendQueued,
    sendVerification,
    sendVerificationAfterSave,
  };
}
