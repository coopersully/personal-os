import { useId } from "react";
import { Circle, ClipPath, Defs, G, Path, Rect, Text } from "react-native-svg";
import type { Letter } from "./inbox-glance";

export const inboxPictureHeight = 250;
/** The part of the canvas the letter fills, for the button laid over it. */
export const letterBounds = { left: 64, top: 30, width: 262 };

/** Left and right in turn, so a few envelopes look as settled as many. */
const places = [
  [14, 52, -7],
  [346, 60, -10],
  [10, 112, -11],
  [348, 118, -12],
  [20, 142, 5],
  [316, 22, 9],
  [38, 18, 1],
  [350, 178, -2],
  [16, 172, 8],
  [112, 4, 3],
  [252, 5, -5],
  [182, 3, 8],
  [336, 208, -14],
  [26, 206, -2],
] as const;

/**
 * One letter on top of the mail already handled. The letter is the conversation waiting longest,
 * with a page behind it for a second and a third; with nobody waiting the envelope is closed.
 * Each small envelope is one email handled today, up to fourteen.
 */
export function InboxArt({
  letter,
  color = "#7a3b9c",
  initialColor = "#ffffff",
  waiting,
  handled,
}: {
  letter: Letter | null;
  /** The sender's color in the list, and the ink that reads on it. */
  color?: string | undefined;
  initialColor?: string | undefined;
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
          <Path d="M64 138 L195 70 L326 138 V250 H64Z" fill="#7c0338" />
          {waiting > 2 && <Page fill="#f3b3cb" turn={5} />}
          {waiting > 1 && <Page fill="#ffdbe7" turn={-4} />}
          <Defs>
            <ClipPath id={id}>
              <Rect x={80} y={30} width={222} height={190} />
            </ClipPath>
          </Defs>
          <Page fill="#ffffff" />
          <G clipPath={`url(#${id})`}>
            <Circle cx={112} cy={60} r={17} fill={color} />
            <Text
              x={112}
              y={65.5}
              textAnchor="middle"
              fontSize={16}
              fontWeight="700"
              fill={initialColor}
            >
              {letter.initial}
            </Text>
            <Text x={138} y={58} fontSize={letter.nameSize ?? 17} fontWeight="700" fill="#202024">
              {letter.name}
            </Text>
            <Text x={138} y={75} fontSize={13} fill="#5b5b61">
              {letter.about}
            </Text>
            {letter.lines.map((line, index) => (
              <Text
                // biome-ignore lint/suspicious/noArrayIndexKey: lines have no identity but place.
                key={index}
                x={95}
                y={104 + index * 22}
                fontSize={18}
                fontWeight="600"
                fill="#202024"
              >
                {line}
              </Text>
            ))}
          </G>
          <Path d="M64 142 L195 210 L326 142 V250 H64Z" fill="#ffd3e2" />
          <Path d="M64 142 L195 210 L326 142" fill="none" stroke="#ffffff" strokeWidth={2} />
        </>
      ) : (
        <>
          <Rect x={64} y={76} width={262} height={200} rx={16} fill="#ffd3e2" />
          <Path d="M68 250 L166 164 M322 250 L224 164" stroke="#f3b3cb" strokeWidth={2} />
          <Path
            d="M66 84 Q71 76 80 76 H310 Q319 76 324 84 L206 172 Q195 180 184 172Z"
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

function Page({ fill, turn = 0 }: { fill: string; turn?: number }) {
  return (
    <Rect
      x={80}
      y={30}
      width={230}
      height={180}
      rx={16}
      fill={fill}
      transform={`rotate(${turn} 195 210)`}
    />
  );
}

const ENVELOPES = 24;
const PER_ROW = 8;

export const recapArtHeight = (handled: number) =>
  handled ? Math.ceil(Math.min(handled, ENVELOPES) / PER_ROW) * 36 + 14 : 12;

/** One envelope for each email handled without the person, up to three rows of them. */
export function RecapArt({ handled }: { handled: number }) {
  return Array.from({ length: Math.min(handled, ENVELOPES) }, (_, index) => index).map((index) => (
    <G
      key={index}
      transform={`translate(${29 + (index % PER_ROW) * 42} ${6 + Math.floor(index / PER_ROW) * 36})`}
    >
      <Rect width={34} height={24} rx={5} fill="#ffffff" fillOpacity={0.9} />
      <Path d="M3 5l14 9 14-9" fill="none" stroke="#17603f" strokeWidth={2} />
    </G>
  ));
}
