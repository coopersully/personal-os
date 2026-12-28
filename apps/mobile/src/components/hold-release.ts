/** How long a browser may take to turn a lifted finger into a click. */
const clickDelayMs = 50;

/**
 * Lets go of a hold without pressing anything. A browser turns the lifted finger into a click on
 * whatever is under it by then, which is the menu the hold just opened. The iPhone app has no such
 * click, and no document.
 */
export function ignoreRelease() {
  if (typeof document === "undefined") return;
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const finish = () => {
    document.removeEventListener("click", stop, true);
    document.removeEventListener("pointerdown", finish, true);
    document.removeEventListener("pointerup", lifted, true);
  };
  const lifted = () => setTimeout(finish, clickDelayMs);
  document.addEventListener("click", stop, true);
  document.addEventListener("pointerup", lifted, true);
  // A new press means that the finger is already up, however the browser reported it.
  document.addEventListener("pointerdown", finish, true);
}
