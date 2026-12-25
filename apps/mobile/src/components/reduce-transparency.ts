import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";

/** Whether the person asked iOS for solid surfaces instead of blurred ones. */
export function useReduceTransparency() {
  const [reduce, setReduce] = useState(Platform.OS === "ios");
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    // Stay opaque until the initial read succeeds. A live change takes precedence.
    let pending = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      (value) => {
        pending = false;
        setReduce(value);
      },
    );
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((value) => {
        if (pending) setReduce(value);
      })
      .catch(() => undefined);
    return () => {
      pending = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}
