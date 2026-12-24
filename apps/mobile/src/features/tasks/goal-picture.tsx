import { Circle, Path, Text } from "react-native-svg";
import { climb } from "./picture-logic";

export const summitHeight = 250;

/** The person on the way up, with the top named. `share` is 0 to 1. */
export function Summit({
  share,
  you,
  summit,
}: {
  share: number;
  you?: string | undefined;
  summit: string;
}) {
  const { you: at, behind, ahead } = climb(share);
  // Ends beside the dot, or starts at the edge while the dot is still near it.
  const beside = at.x - 16 - (you?.length ?? 0) * 9 > 8;
  return (
    <>
      <Path d="M0 250 L70 150 L120 180 L280 28 L390 170 V250Z" fill="#ffffff" opacity={0.14} />
      <Path
        d="M0 250 L110 190 L170 206 L280 28 L330 120 L390 200 V250Z"
        fill="#3a2300"
        opacity={0.45}
      />
      <Path
        d={ahead}
        fill="none"
        stroke="#ffffff"
        strokeWidth={4}
        strokeLinecap="round"
        strokeDasharray="1 10"
      />
      <Path
        d={behind}
        fill="none"
        stroke="#ffd98a"
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M280 30V4h22l-6 7 6 7h-22"
        fill="#ffffff"
        stroke="#ffffff"
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      <Circle cx={at.x} cy={at.y} r={18} fill="#ffd98a" opacity={0.35} />
      <Circle cx={at.x} cy={at.y} r={10} fill="#ffd98a" />
      {!!you && (
        <Text
          x={beside ? at.x - 16 : 12}
          y={at.y - (beside ? 18 : 28)}
          textAnchor={beside ? "end" : "start"}
          fontSize={15}
          fontWeight="700"
          fill="#ffffff"
        >
          {you}
        </Text>
      )}
      <Text x={310} y={18} fontSize={14} fontWeight="600" fill="#ffffff">
        {summit}
      </Text>
    </>
  );
}
