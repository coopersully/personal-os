let context: AudioContext | undefined;

/** A soft, short two-note tone. Browsers that refuse audio stay quiet. */
export function checkFeedback() {
  try {
    const Audio =
      globalThis.AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    context ??= new Audio();
    const at = context.currentTime;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.08, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    gain.connect(context.destination);
    const tone = context.createOscillator();
    tone.type = "sine";
    tone.frequency.setValueAtTime(880, at);
    tone.frequency.setValueAtTime(1320, at + 0.06);
    tone.connect(gain);
    tone.start(at);
    tone.stop(at + 0.2);
  } catch {
    // Sound is a flourish; the check itself never depends on it.
  }
}
