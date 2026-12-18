import { usePreventRemove } from "expo-router";
import { useState } from "react";
import { Alert, Platform } from "react-native";
/** Protect both native Back and interactive dismissal, including pending writes. */
export function useDirtyDismiss(dirty: boolean, pending: boolean) {
  const [leaving, setLeaving] = useState(false);
  const disable = usePreventRemove(!leaving && (dirty || pending), ({ repeat }) => {
    if (pending) return;
    const discard = () => {
      setLeaving(true);
      repeat();
    };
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
  });
  return () => {
    setLeaving(true);
    disable();
  };
}
