import { createRitualsApiClient } from "@personal-os/api-client/rituals";
import type {
  RitualActionInput,
  RitualActionResult,
  RitualResponseInput,
  RitualState,
} from "@personal-os/domain";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../api.js";
import { isDesktop } from "./bridge.js";
export function ritualDeviceId() {
  let id = localStorage.getItem("nohmi.ritual-device");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("nohmi.ritual-device", id);
  }
  return id;
}
export const readRitualState = () =>
  isDesktop() ? invoke<RitualState>("ritual_state") : api.getCurrentRitual();
export const openCurrentRitual = () => (isDesktop() ? invoke("ritual_open") : Promise.resolve());
function nativeRitualMutations(autoConfirmRequestId?: string) {
  return createRitualsApiClient(<T>(path: string, init?: RequestInit) =>
    invoke<T>("ritual_mutate", {
      path,
      method: init?.method,
      body: JSON.parse(String(init?.body)),
      ...(autoConfirmRequestId ? { autoConfirmRequestId } : {}),
    }),
  );
}
export const submitRitualResponse = (id: string, stepId: string, input: RitualResponseInput) =>
  (isDesktop() ? nativeRitualMutations() : api).saveRitualResponse(id, stepId, input);
export async function submitRitualAction(
  id: string,
  input: RitualActionInput,
): Promise<RitualActionResult> {
  if (!isDesktop()) return api.recordRitualAction(id, input);
  // Persist the follow-up identifier with the press so native replay can finish after webview exit.
  if (input.kind === "snooze") {
    return nativeRitualMutations(crypto.randomUUID()).recordRitualAction(id, {
      ...input,
      requireConfirmation: true,
    });
  }
  return nativeRitualMutations().recordRitualAction(id, input);
}

export const showRitualPreview = (state: RitualState | null, completed = false) =>
  invoke("ritual_preview", { state, completed });

/** Confirms the ritual window is ready; `expanded` says it opens as the checklist, not the card. */
export const ritualContentReady = (occurrenceId: string) =>
  invoke<{ expanded?: boolean } | null>("ritual_ready", { occurrenceId });

/** The shell grows an already-resting card when the person opens it from quick access. */
export function onRitualExpanded(handler: (occurrenceId: string) => void) {
  return listen<string>("ritual-expanded", (event) => handler(event.payload));
}

/** Grows the desktop ritual window from its resting card into the checklist, or back. */
export const setRitualExpanded = (occurrenceId: string, expanded: boolean) =>
  invoke("ritual_set_expanded", { occurrenceId, expanded });
