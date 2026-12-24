/** `react-native-svg` for DOM tests: drawings carry no text, so only their children matter. */
import type { ReactNode } from "react";

const Shape = ({ children }: { children?: ReactNode }) => <>{children}</>;
export default Shape;
export {
  Shape as Circle,
  Shape as Defs,
  Shape as G,
  Shape as LinearGradient,
  Shape as Path,
  Shape as Rect,
  Shape as Stop,
};
