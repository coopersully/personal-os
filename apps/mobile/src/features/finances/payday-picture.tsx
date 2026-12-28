import { Circle, Path } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";

export const sunriseHeight = 286;
/**
 * Payday morning. The sun is up once the paycheck has arrived, and still behind the hill before. It
 * comes up from below.
 */
export function SunrisePicture({ arrived }: { arrived: boolean }) {
  const y =
    (arrived ? 156 : 232) +
    (1 - step(useDrawing(arrived ? "payday" : "before payday"), 0, 1)) * 110;
  return (
    <>
      <Circle cx={195} cy={y} r={150} fill="#ffffff" opacity={0.18} />
      <Circle cx={195} cy={y} r={108} fill="#ffffff" opacity={0.25} />
      <Circle cx={195} cy={y} r={70} fill="#fff6dc" />
      <Path d="M0 214 C70 186 130 208 200 200 S330 176 390 196 V286 H0Z" fill="#17603f" />
      <Path d="M0 240 C90 222 160 246 240 232 S350 222 390 232 V286 H0Z" fill="#0c3626" />
    </>
  );
}
