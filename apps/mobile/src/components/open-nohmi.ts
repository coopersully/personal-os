import { openMainApp } from "../navigation/workspace-app";
import { actionToast } from "./action-toast";

/** Leaves a workspace's own app for the main nohmi app, and says so when it isn't there. */
export async function openNohmi(path = "") {
  if (!(await openMainApp(path)))
    actionToast("Couldn’t open nohmi").error("Check that it’s installed.");
}
