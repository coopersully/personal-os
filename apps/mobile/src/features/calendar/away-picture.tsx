import { Circle, Path } from "react-native-svg";
import type { PicturePalette } from "../../components/picture-palette";

export const awayPalette: PicturePalette = {
  top: "#0d2a52",
  middle: "#285a86",
  bottom: "#e2a57c",
  ink: "#ffffff",
  dark: true,
};
export const awayPictureHeight = 170;

/** Hills that aren't home, with the sun going down behind them. */
export function AwayPicture() {
  return (
    <>
      <Circle cx={300} cy={86} r={30} fill="#ffd98a" />
      <Path d="M0 112 C60 70 110 96 160 80 S270 60 390 104 V170 H0Z" fill="#1b4466" />
      <Path d="M0 136 C90 108 170 130 240 116 S350 112 390 126 V170 H0Z" fill="#0d2a44" />
    </>
  );
}
