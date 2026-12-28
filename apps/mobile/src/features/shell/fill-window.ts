/**
 * Fills the browser window. These screens open before the shell frame gives the page a height, so
 * an absolute fill would collapse onto the top edge. React Native Web draws `fixed`, which React
 * Native's types leave out.
 */
export const fillWindow = {
  position: "fixed" as "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};
