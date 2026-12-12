import {
  type AutomationHostScheduleCreateInput,
  automationHostScheduleCreateInputSchema,
} from "@personal-os/domain";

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
  // Two screens assemble the same intent in different property orders.
  // Serialize the server's parsed shape, including the normalized label.
  const normalized = automationHostScheduleCreateInputSchema.parse(input);
  const key = JSON.stringify([session, normalized]);
  const registrationId = attempts.get(key) ?? uuid();
  attempts.set(key, registrationId);
  return {
    input: { ...normalized, registrationId },
    settle() {
      if (attempts.get(key) === registrationId) attempts.delete(key);
    },
  };
}
