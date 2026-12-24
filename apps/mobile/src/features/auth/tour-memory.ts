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
 * Rejects when the phone's storage does; the caller then shows nothing. A new person's tour is
 * noted as due, so closing nohmi during setup only moves it to the next launch.
 */
export async function planTour(userId: string): Promise<TourPlan> {
  const saved = await SecureStore.getItemAsync(tourKey(userId));
  if (saved === "seen") return "none";
  if (saved === "due") return "open";
  if (!signedInHere || (await SecureStore.getItemAsync(earlierKey)) === "seen") return "offer";
  await SecureStore.setItemAsync(tourKey(userId), "due");
  return "open";
}

/** Saved before anything is shown, so a failed save can never make the tour come back. */
export const rememberTour = (userId: string) => SecureStore.setItemAsync(tourKey(userId), "seen");
