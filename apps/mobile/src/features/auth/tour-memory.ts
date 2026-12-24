import * as SecureStore from "expo-secure-store";

/** Earlier versions showed another tour before sign-in and remembered it for the whole device. */
const earlierKey = "personal-os.mobile.workspace-tour.v1";
const tourKey = (userId: string) => `personal-os.mobile.workspace-tour.v2.${userId}`;

/**
 * What a signed-in person is due. `open`: someone new, so the tour opens by itself. `offer`:
 * someone who already used nohmi, so one notice mentions it. `none`: they have had it.
 */
export type TourPlan = "open" | "offer" | "none";

let signedInHere = false;
/** The person came through the sign-in page in this run, rather than from a saved session. */
export const noteSignIn = () => {
  signedInHere = true;
};
/** For tests, where every case is its own run of the app. */
export const forgetSignIn = () => {
  signedInHere = false;
};

/**
 * Notes that a new person's tour is due. Call it as soon as they are signed in: closing nohmi
 * during setup, even on the permissions page, then only moves the tour to the next launch.
 */
export async function noteNewPerson(userId: string) {
  if (!signedInHere) return;
  if (await SecureStore.getItemAsync(tourKey(userId))) return;
  if ((await SecureStore.getItemAsync(earlierKey)) === "seen") return;
  await SecureStore.setItemAsync(tourKey(userId), "due");
}

/** Rejects when the phone's storage does; the caller then shows nothing. */
export async function planTour(userId: string): Promise<TourPlan> {
  await noteNewPerson(userId);
  const saved = await SecureStore.getItemAsync(tourKey(userId));
  if (saved === "seen") return "none";
  return saved === "due" ? "open" : "offer";
}

export const rememberTour = (userId: string) => SecureStore.setItemAsync(tourKey(userId), "seen");
