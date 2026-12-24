import { useId } from "react";
import { Circle, ClipPath, Defs, G, Path, Rect, Text } from "react-native-svg";
import type { Letter } from "./inbox-glance";

export const inboxPictureHeight = 230;
/** The part of the canvas the letter fills, for the button laid over it. */
export const letterBounds = { left: 96, top: 40, width: 198 };

/** Left and right in turn, so a few envelopes look as settled as many. */
const places = [
  [22, 30, -7],
  [344, 50, -10],
  [20, 100, -11],
  [306, 84, -12],
  [66, 64, -5],
  [350, 122, -12],
  [58, 140, 9],
  [300, 18, 1],
  [24, 178, -2],
  [312, 158, -14],
  [110, 14, 3],
  [346, 176, -2],
  [250, 6, -5],
  [180, 10, 8],
] as const;

/**
 * One letter on top of the mail already handled. The letter is the conversation waiting longest,
 * with a page behind it for a second and a third; with nobody waiting the envelope is closed.
 * Each small envelope is one email handled today, up to fourteen.
 */
export function InboxArt({
  letter,
  waiting,
  handled,
}: {
  letter: Letter | null;
  waiting: number;
  handled: number;
}) {
  const id = useId().replace(/:/g, "");
  return (
    <>
      {places.slice(0, handled).map(([x, y, turn]) => (
        <G
          key={`${x}-${y}`}
          transform={`translate(${x} ${y}) rotate(${turn})`}
          opacity={0.42}
          fill="none"
          stroke="#ffffff"
          strokeWidth={1.8}
          strokeLinejoin="round"
        >
          <Rect width={30} height={20} rx={4} />
          <Path d="M1 3l14 10 14-10" />
        </G>
      ))}
      {letter ? (
        <>
          <Path d="M96 120 L195 58 L294 120 V230 H96Z" fill="#7c0338" />
          {waiting > 2 && (
            <Rect
              x={112}
              y={42}
              width={166}
              height={160}
              rx={14}
              fill="#f3b3cb"
              transform="rotate(6 195 200)"
            />
          )}
          {waiting > 1 && (
            <Rect
              x={112}
              y={42}
              width={166}
              height={160}
              rx={14}
              fill="#ffdbe7"
              transform="rotate(-5 195 200)"
            />
          )}
          <Defs>
            <ClipPath id={id}>
              <Rect x={112} y={40} width={160} height={170} />
            </ClipPath>
          </Defs>
          <Rect x={112} y={40} width={166} height={170} rx={14} fill="#ffffff" />
          <G clipPath={`url(#${id})`}>
            <Circle cx={138} cy={68} r={14} fill="#7a3b9c" />
            <Text
              x={138}
              y={72.5}
              textAnchor="middle"
              fontSize={13}
              fontWeight="700"
              fill="#ffffff"
            >
              {letter.initial}
            </Text>
            <Text x={160} y={66} fontSize={14} fontWeight="700" fill="#202024">
              {letter.name}
            </Text>
            <Text x={160} y={82} fontSize={12} fill="#5b5b61">
              {letter.about}
            </Text>
            {letter.lines.map((line, index) => (
              <Text
                key={line}
                x={126}
                y={112 + index * 18}
                fontSize={14}
                fontWeight="500"
                fill="#202024"
              >
                {line}
              </Text>
            ))}
          </G>
          <Path d="M96 122 L195 186 L294 122 V230 H96Z" fill="#ffd3e2" />
          <Path d="M96 122 L195 186 L294 122" fill="none" stroke="#ffffff" strokeWidth={2} />
        </>
      ) : (
        <>
          <Rect x={96} y={88} width={198} height={160} rx={14} fill="#ffd3e2" />
          <Path d="M100 230 L172 160 M290 230 L218 160" stroke="#f3b3cb" strokeWidth={2} />
          <Path
            d="M98 95 Q102 88 110 88 H280 Q288 88 292 95 L204 164 Q195 171 186 164Z"
            fill="#ffe6ee"
            stroke="#ffffff"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        </>
      )}
    </>
  );
}
