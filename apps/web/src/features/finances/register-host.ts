import { financeRegistrationIntent } from "@personal-os/api-client";
import type { AutomationHostScheduleCreateInput } from "@personal-os/domain";
import type { QueryClient } from "@tanstack/react-query";
import { api } from "../../api.js";
import type { PreferenceSession } from "../workspace-settings/account-save-session";

/** Both registration forms share a pending receipt until the server confirms it. */
export async function register(
  cache: QueryClient,
  session: PreferenceSession,
  input: AutomationHostScheduleCreateInput,
) {
  const intent = financeRegistrationIntent(cache, JSON.stringify(session), input, () =>
    crypto.randomUUID(),
  );
  const response = await api.createAutomationHostSchedule(intent.input);
  intent.settle();
  return response;
}
