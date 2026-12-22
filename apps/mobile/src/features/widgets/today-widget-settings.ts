/** Widgets and Siri exist only on iPhone; other platforms keep no lock-screen setting. */
export function showTitlesOnLockScreen(): boolean {
  return false;
}
export function setShowTitlesOnLockScreen(_show: boolean): boolean {
  return false;
}
export function showRitualStepsOnLockScreen(): boolean {
  return false;
}
export function setShowRitualStepsOnLockScreen(_show: boolean): boolean {
  return false;
}
