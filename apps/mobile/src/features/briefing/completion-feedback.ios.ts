import { requireOptionalNativeModule } from "expo";
import * as Haptics from "expo-haptics";

const sound = requireOptionalNativeModule<{ play(): void }>("CompletionFeedback");

/**
 * A success haptic and a short system click. A build without the native module stays quiet;
 * neither is ever required for the check itself.
 */
export function checkFeedback() {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  try {
    sound?.play();
  } catch {
    // Sound is a flourish.
  }
}
