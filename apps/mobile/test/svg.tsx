/** `react-native-svg` for DOM tests: drawings carry no text, so only their children matter. */
import type { ReactNode } from "react";

const Shape = ({ children }: { children?: ReactNode }) => <>{children}</>;
export default Shape;
export {
  Shape as Circle,
  Shape as ClipPath,
  Shape as Defs,
  Shape as Ellipse,
  Shape as G,
  Shape as Image,
  Shape as Line,
  Shape as LinearGradient,
  Shape as Mask,
  Shape as Path,
  Shape as RadialGradient,
  Shape as Rect,
  Shape as Stop,
  Shape as Text,
};
