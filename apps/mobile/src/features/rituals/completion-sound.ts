import { useAudioPlayer } from "expo-audio";

export function useCompletionSound() {
  return useAudioPlayer(require("./ritual-complete.wav"));
}
