import { ExtensionStorage } from "@bacons/apple-targets";
import Constants from "expo-constants";

// Finances' widget and Siri setting, written to the App Group. The Swift reader is
// targets/widgets/_shared/FinanceWidgetSession.swift (FinanceWidgetSettings); keep the key in step.
const showAmountsKey = "financeShowAmountsWhenLocked";

function storage() {
  const bundleIdentifier = Constants.expoConfig?.ios?.bundleIdentifier;
  return bundleIdentifier ? new ExtensionStorage(`group.${bundleIdentifier}`) : null;
}

/** Whether a locked iPhone may show Finances amounts and bill names. Off until turned on. */
export function showAmountsWhenLocked(): boolean {
  try {
    return storage()?.get(showAmountsKey) === "1";
  } catch {
    return false;
  }
}

/**
 * Turns amounts on a locked iPhone on or off, then redraws every widget. Returns false when the
 * App Group is not provisioned, so the caller can say the change did not save.
 */
export function setShowAmountsWhenLocked(show: boolean): boolean {
  const shared = storage();
  if (!shared) return false;
  try {
    if (show) shared.set(showAmountsKey, "1");
    else shared.remove(showAmountsKey);
    if ((shared.get(showAmountsKey) === "1") !== show) return false;
    ExtensionStorage.reloadWidget();
    return true;
  } catch {
    return false;
  }
}
