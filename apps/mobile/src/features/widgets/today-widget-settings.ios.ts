import { ExtensionStorage } from "@bacons/apple-targets";
import Constants from "expo-constants";

// Today's widget and Siri settings, written to the App Group for the widget extension and the
// app's own App Intents. The Swift reader is targets/widgets/_shared/TodayWidgetSession.swift
// (TodayWidgetSettings); keep the key in step with it.
const showTitlesKey = "todayShowTitlesOnLockScreen";

function storage() {
  const bundleIdentifier = Constants.expoConfig?.ios?.bundleIdentifier;
  return bundleIdentifier ? new ExtensionStorage(`group.${bundleIdentifier}`) : null;
}

/** Whether a locked iPhone may show Today's titles. Off until the person turns it on. */
export function showTitlesOnLockScreen(): boolean {
  try {
    return storage()?.get(showTitlesKey) === "1";
  } catch {
    return false;
  }
}

/**
 * Turns titles on a locked iPhone on or off, then asks every widget to redraw. Returns false when
 * the App Group is not provisioned, so the caller can say the change did not save.
 */
export function setShowTitlesOnLockScreen(show: boolean): boolean {
  const shared = storage();
  if (!shared) return false;
  try {
    if (show) shared.set(showTitlesKey, "1");
    else shared.remove(showTitlesKey);
    if ((shared.get(showTitlesKey) === "1") !== show) return false;
    ExtensionStorage.reloadWidget();
    return true;
  } catch {
    return false;
  }
}
