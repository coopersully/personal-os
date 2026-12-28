import { usePreventRemove } from "expo-router";
import { useState } from "react";
import { Alert, Platform } from "react-native";
import { useLeaveGuard } from "../../features/shell/leave-guard";

export function askToDiscard(discard: () => void) {
  // React Native Web has no Alert dialog: the browser asks instead.
  if (Platform.OS === "web") {
    if (globalThis.confirm("Discard changes?\n\nYour unsaved changes will be lost.")) discard();
    return;
  }
  Alert.alert("Discard changes?", "Your unsaved changes will be lost.", [
    { text: "Keep editing", style: "cancel" },
    {
      text: "Discard",
      style: "destructive",
      onPress: discard,
    },
  ]);
}

/**
 * Protects native Back, interactive dismissal, including pending writes, and every way the frame
 * around the page leads elsewhere (`leavePage`).
 */
export function useDirtyDismiss(dirty: boolean, pending: boolean) {
  const [leaving, setLeaving] = useState(false);
  const disable = usePreventRemove(!leaving && (dirty || pending), ({ repeat }) => {
    if (pending) return;
    askToDiscard(() => {
      setLeaving(true);
      repeat();
    });
  });
  const permit = () => {
    setLeaving(true);
    disable();
  };
  // Another page takes this one's place without removing it, so the frame asks before it moves.
  useLeaveGuard(!leaving && dirty && !pending, (proceed) =>
    askToDiscard(() => {
      permit();
      proceed();
    }),
  );
  return permit;
}
