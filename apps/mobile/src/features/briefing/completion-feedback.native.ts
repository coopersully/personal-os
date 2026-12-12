import * as Haptics from "expo-haptics";

/** Android: a success haptic. Never required for the check itself. */
export function checkFeedback() {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}
