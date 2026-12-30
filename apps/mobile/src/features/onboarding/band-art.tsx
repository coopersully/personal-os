import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Mask,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";

/** What the sample drawings say. */
const words = {
  initial: "M",
  sender: "Maya Chen",
  letter: "Free on Saturday?",
  count: "4",
  done: "of 8 done",
  free: "Free",
  rent: "Rent",
  phone: "Phone",
  payday: "Payday",
};

/** The four workspace headers, made small: each on a band 354 wide and 140 high. */
export const bandWidth = 354;
export const bandHeight = 140;

const white = "#ffffff";
const ink = "#202024";

function Paper({ fill, turn }: { fill: string; turn: number }) {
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

function MailBand() {
  return (
    <>
      <Circle cx={246} cy={150} r={128} fill="#ff7fae" opacity={0.08} />
      <Circle cx={246} cy={150} r={104} fill="#ff7fae" opacity={0.1} />
      <Circle cx={246} cy={150} r={80} fill="#ff7fae" opacity={0.14} />
      <G transform="translate(146 30) scale(.51)">
        <Path d="M64 138 L195 70 L326 138 V260 H64Z" fill="#7c0338" />
        <Paper fill="#f3b3cb" turn={5} />
        <Paper fill="#ffdbe7" turn={-4} />
        <Paper fill={white} turn={0} />
        <Circle cx={112} cy={62} r={19} fill="#7a3b9c" />
        <SvgText x={112} y={69} textAnchor="middle" fontSize={19} fontWeight="700" fill={white}>
          {words.initial}
        </SvgText>
        <SvgText x={142} y={70} fontSize={24} fontWeight="700" fill={ink}>
          {words.sender}
        </SvgText>
        <SvgText x={95} y={110} fontSize={24} fontWeight="600" fill={ink}>
          {words.letter}
        </SvgText>
        <Path d="M64 142 L195 210 L326 142 V270 H64Z" fill="#ffd3e2" />
        <Path d="M64 142 L195 210 L326 142" fill="none" stroke={white} strokeWidth={3} />
      </G>
    </>
  );
}

const stones = [
  [142.4, 123.0],
  [158.8, 91.7],
  [185.2, 68.2],
  [218.3, 55.6],
  [253.7, 55.6],
  [286.8, 68.2],
  [313.2, 91.7],
  [329.6, 123.0],
] as const;
function TasksBand() {
  return (
    <>
      {stones.map(([x, y], index) => (
        <G key={x}>
          {index < 4 ? (
            <>
              <Circle cx={x} cy={y} r={14.5} fill={white} />
              <Path
                d="M-8 0l6 6 10-12"
                transform={`translate(${x} ${y}) scale(.7)`}
                fill="none"
                stroke="#4318a0"
                strokeWidth={3.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : index === 4 ? (
            <Circle cx={x} cy={y} r={17} fill="#ffd98a" />
          ) : (
            <Circle
              cx={x}
              cy={y}
              r={14.5}
              fill="none"
              stroke={white}
              strokeOpacity={0.6}
              strokeWidth={2}
              strokeDasharray="3 5"
              strokeLinecap="round"
            />
          )}
        </G>
      ))}
      <SvgText
        x={236}
        y={112}
        textAnchor="middle"
        fontSize={36}
        fontWeight="700"
        letterSpacing={-1.5}
        fill={white}
      >
        {words.count}
      </SvgText>
      <SvgText x={236} y={129} textAnchor="middle" fontSize={13} fontWeight="500" fill={white}>
        {words.done}
      </SvgText>
    </>
  );
}

const hours = [
  [0, "#c99bab"],
  [0.14, "#f3b99a"],
  [0.28, "#a9cfe8"],
  [0.62, "#cbe5f4"],
  [0.8, "#f6c48d"],
  [0.95, "#7f66a0"],
  [1, "#6b5a96"],
] as const;
const fade = [
  [0, 0],
  [0.3, 0.12],
  [0.62, 0.75],
  [0.8, 1],
] as const;
const events = [
  [25.3, 22.3, "#0f3f8c"],
  [63.2, 34.9, "#a3064c"],
  [126.4, 22.3, "#17603f"],
  [227.6, 34.9, "#0f3f8c"],
  [290.8, 34.9, "#4318a0"],
] as const;
function CalendarBand() {
  return (
    <>
      <Defs>
        <LinearGradient id="setup-day" x1="0" y1="0" x2="1" y2="0">
          {hours.map(([offset, color]) => (
            <Stop key={offset} offset={offset} stopColor={color} />
          ))}
        </LinearGradient>
        <LinearGradient id="setup-day-fade" x1="0" y1="0" x2="0" y2="1">
          {fade.map(([offset, opacity]) => (
            <Stop key={offset} offset={offset} stopColor={white} stopOpacity={opacity} />
          ))}
        </LinearGradient>
        <Mask id="setup-day-mask" maskUnits="userSpaceOnUse" x={0} y={0} width={354} height={140}>
          <Rect y={22} width={354} height={118} fill="url(#setup-day-fade)" />
        </Mask>
      </Defs>
      <Rect width={354} height={140} fill="url(#setup-day)" mask="url(#setup-day-mask)" />
      <Circle cx={196} cy={58} r={22} fill={white} opacity={0.3} />
      <Circle cx={196} cy={58} r={12} fill="#ffb62e" />
      <Path d="M196 74V126" stroke={ink} strokeWidth={2} strokeDasharray="2 4" />
      {events.map(([x, width, color]) => (
        <Rect key={x} x={x} y={93} width={width} height={29} rx={8} fill={color} />
      ))}
      <Rect x={151.7} y={93} width={72.9} height={29} rx={8} fill={white} opacity={0.65} />
      <SvgText x={202.6} y={112} textAnchor="middle" fontSize={12.5} fontWeight="600" fill={ink}>
        {words.free}
      </SvgText>
    </>
  );
}

const runway =
  "M0 82C17 82 17 82 34 82C55 82 55 88 76 88C97 88 97 98 118 98C143 98 143 102 168 102C191 102 191 113 214 113C238 113 238 118 262 118C284 118 284 124 306 124";
function FinancesBand() {
  return (
    <>
      <Circle cx={306} cy={140} r={62} fill="#ffd98a" opacity={0.16} />
      <Circle cx={306} cy={140} r={40} fill="#ffd98a" opacity={0.3} />
      <Circle cx={306} cy={140} r={23} fill="#ffd98a" />
      <Path d={`${runway}V140H0Z`} fill="#c9f5d9" opacity={0.22} />
      <Path d={runway} fill="none" stroke="#c9f5d9" strokeWidth={3.5} strokeLinecap="round" />
      <Circle cx={118} cy={98} r={5.5} fill={white} />
      <Circle cx={214} cy={113} r={5.5} fill={white} />
      <Circle cx={34} cy={82} r={8} fill={white} />
      <SvgText x={122} y={86} fontSize={12.5} fontWeight="500" fill={white}>
        {words.rent}
      </SvgText>
      <SvgText x={218} y={101} fontSize={12.5} fontWeight="500" fill={white}>
        {words.phone}
      </SvgText>
      <SvgText x={338} y={72} textAnchor="end" fontSize={13} fontWeight="600" fill={white}>
        {words.payday}
      </SvgText>
    </>
  );
}

const drawings = {
  mail: MailBand,
  calendar: CalendarBand,
  tasks: TasksBand,
  finances: FinancesBand,
} as const;

export function BandArt({ workspace, width }: { workspace: keyof typeof drawings; width: number }) {
  const Drawing = drawings[workspace];
  return (
    <Svg
      width={width}
      height={(width / bandWidth) * bandHeight}
      viewBox={`0 0 ${bandWidth} ${bandHeight}`}
    >
      <Drawing />
    </Svg>
  );
}
