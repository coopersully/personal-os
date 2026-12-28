import type { User } from "@personal-os/domain";

/** Whether the account still has setup to do. Setup finished or skipped anywhere counts. */
export const setupDue = (user: Pick<User, "setup"> | null | undefined) =>
  user?.setup?.status === "not_started" || user?.setup?.status === "in_progress";
