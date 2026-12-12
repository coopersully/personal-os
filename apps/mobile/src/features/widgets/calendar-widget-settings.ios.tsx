import { ExtensionStorage } from "@bacons/apple-targets";
import Constants from "expo-constants";
import { useState } from "react";
import { actionToast } from "../../components/action-toast";
import { Section, ToggleRow } from "../tasks/ui";

// A device-only Calendar setting for the iPhone widgets. The Swift reader is
// targets/widgets/_shared/CalendarToday.swift (CalendarWidgetSettings); keep the key in step.
export const hideLockScreenTitlesKey = "calendarHideLockScreenTitles";

function storage() {
  const bundle = Constants.expoConfig?.ios?.bundleIdentifier;
  return bundle ? new ExtensionStorage(`group.${bundle}`) : null;
}

export function readHideLockScreenTitles(): boolean {
  try {
    return storage()?.get(hideLockScreenTitlesKey) === "1";
  } catch {
    return false;
  }
}

/** Saves the choice for this iPhone's Lock Screen widgets; success is silent, as autosaves are. */
export function writeHideLockScreenTitles(hide: boolean): boolean {
  const store = storage();
  try {
    if (!store) throw new Error("Widgets aren't set up on this iPhone.");
    if (hide) store.set(hideLockScreenTitlesKey, 1);
    else store.remove(hideLockScreenTitlesKey);
    ExtensionStorage.reloadWidget();
    return true;
  } catch (error) {
    actionToast("Couldn’t change Lock Screen titles").error(
      error instanceof Error ? error.message : "Try again.",
    );
    return false;
  }
}

export function CalendarWidgetSettings() {
  const [hide, setHide] = useState(readHideLockScreenTitles);
  return (
    <Section title="This iPhone">
      <ToggleRow
        label="Hide titles on the Lock Screen"
        detail="Calendar widgets on the Lock Screen show every event as Busy."
        icon="calendar"
        value={hide}
        onChange={(value) => {
          if (writeHideLockScreenTitles(value)) setHide(value);
        }}
      />
    </Section>
  );
}
