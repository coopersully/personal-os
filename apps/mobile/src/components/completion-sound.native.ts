import { type AudioPlayer, createAudioPlayer } from "expo-audio";
import tick from "../../assets/sounds/complete.wav";

// One short, soft tick (scripts/generate-completion-sound.py). expo-audio's default audio mode
// respects the silent switch, so there is no in-app sound setting.
let player: AudioPlayer | null = null;
export function playTick() {
  try {
    player ??= createAudioPlayer(tick);
    player.volume = 0.6;
    void player.seekTo(0);
    player.play();
  } catch {
    // Sound is a courtesy; a device that can't play it still gets the haptic.
    player = null;
  }
}
