import type { AutomationHostScheduleCreateInput } from "@personal-os/domain";

// Each mounted session retains undecided registrations across failed replies and
// navigation. Two successful, intentionally identical registrations get different IDs.
const registrationAttempts = new WeakMap<object, Map<string, string>>();
export function financeRegistrationIntent(
  client: object,
  session: string,
  input: AutomationHostScheduleCreateInput,
  uuid: () => string,
) {
  const attempts = registrationAttempts.get(client) ?? new Map<string, string>();
  registrationAttempts.set(client, attempts);
  const key = JSON.stringify([session, input]);
  const registrationId = attempts.get(key) ?? uuid();
  attempts.set(key, registrationId);
  return {
    input: { ...input, registrationId },
    settle() {
      if (attempts.get(key) === registrationId) attempts.delete(key);
    },
  };
}
