import { createRitualsApiClient } from "@personal-os/api-client/rituals";
import type {
  RitualActionInput,
  RitualActionResult,
  RitualResponseInput,
  RitualState,
} from "@personal-os/domain";
import { invoke } from "@tauri-apps/api/core";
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
export const enableRitualPresentation = (enabled: boolean) =>
  isDesktop() ? invoke("ritual_preferences", { enabled }) : Promise.resolve();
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

export const ritualContentReady = (occurrenceId: string) =>
  invoke("ritual_ready", { occurrenceId });

/** Grows the desktop ritual window from its resting card into the checklist, or back. */
export const setRitualExpanded = (occurrenceId: string, expanded: boolean) =>
  invoke("ritual_set_expanded", { occurrenceId, expanded });

/** Decorative RGBA only: no document/screen capture, answers or credentials cross this bridge. */
export async function publishRitualSkyFrame(
  occurrenceId: string,
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
  dark = false,
) {
  if (!isDesktop()) return false;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 400 ||
    height > 240 ||
    rgba.length !== width * height * 4
  )
    return false;
  let binary = "";
  for (let i = 0; i < rgba.length; i += 8192)
    binary += String.fromCharCode(...rgba.subarray(i, i + 8192));
  return invoke<boolean>("ritual_sky_frame", {
    occurrenceId,
    width,
    height,
    pixels: btoa(binary),
    dark,
  });
}
