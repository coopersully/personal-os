import * as Haptics from "expo-haptics";

export function tick() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}
