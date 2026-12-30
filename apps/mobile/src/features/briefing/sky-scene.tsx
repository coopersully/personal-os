import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { moonPath } from "./ritual-geometry";
import type { todaySky } from "./sky-presentation";

export type SkyLook = Pick<
  ReturnType<typeof todaySky>,
  | "phase"
  | "condition"
  | "celestial"
  | "celestialX"
  | "celestialY"
  | "moonPhase"
  | "cover"
  | "wind"
  | "inkOnDark"
  | "hazeColor"
  | "hillColors"
>;

/** Skies are drawn on pages this wide, repeated across a wider header. */
const page = 390;
const skyHeight = 300;
/** Lower in a wide browser's panel, which starts at its own top edge. */
const hillsIn = (top: number) => (top ? 180 : 120);

/** x, y, radius and opacity. */
const stars = [
  [40, 30, 1.6, 0.8],
  [96, 64, 1.2, 0.6],
  [150, 22, 1.8, 0.9],
  [214, 52, 1.2, 0.6],
  [268, 18, 1.6, 0.8],
  [322, 70, 1.4, 0.7],
  [360, 34, 1.2, 0.6],
  [18, 96, 1.2, 0.5],
  [236, 100, 1.4, 0.6],
  [128, 142, 1.2, 0.5],
  [348, 156, 1.4, 0.6],
] as const;

/** A flat-bottomed cloud, 120 across and 46 high. */
const cloud = "M20 46a18 18 0 0 1-1-36 26 26 0 0 1 45-4 20 20 0 0 1 30 12 14 14 0 0 1 6 28Z";
/** x, y and scale, in the order they join as the sky covers over. */
const clouds = [
  [226, 34, 0.9],
  [306, 84, 0.72],
  [36, -46, 0.8],
  [150, -32, 0.62],
  [196, 98, 1.15],
] as const;

/** Where rain and snow fall: an uneven scatter that never lines up in rows. */
const drops = Array.from({ length: 30 }, (_, index) => ({
  x: (index * 137) % page,
  y: (index * 89 + (index % 3) * 31) % 420,
  size: 1 + (index % 3) * 0.35,
}));

const wet = (condition: SkyLook["condition"]) => condition === "rain" || condition === "storm";
/** What an overcast sky hides. */
const hidden = (condition: SkyLook["condition"]) => condition !== "clear" && condition !== "cloudy";

/** How many clouds the weather calls for, none on a clear day. */
export const cloudCount = ({ condition, cover }: Pick<SkyLook, "condition" | "cover">) => {
  if (condition === "fog") return 0;
  if (hidden(condition)) return clouds.length;
  return condition === "cloudy" ? (cover > 0.6 ? 3 : 2) : cover > 0.3 ? 1 : 0;
};

/** Which of the five moons, from a thin crescent to full, and whether it is on its way out. */
export const moonLook = (phase: number) => ({
  rating: 1 + Math.round((1 - Math.cos(2 * Math.PI * phase)) * 2),
  waning: phase > 0.5,
});

/** The sun by day, higher toward noon, or the moon as it is tonight. Right of the page's title. */
function SunOrMoon({ sky, width }: { sky: SkyLook; width: number }) {
  if (sky.celestial === "moon") {
    const { rating, waning } = moonLook(sky.moonPhase);
    return (
      <G testID="sky-moon" transform={`translate(${width - 78} 14)`}>
        <Circle cx={22} cy={22} r={46} fill="url(#today-moonlight)" />
        <Path
          d={moonPath(rating)}
          fill="#ffe9b0"
          {...(waning && { transform: "rotate(180 22 22)" })}
        />
      </G>
    );
  }
  const x = width - page + 270 + 72 * ((sky.celestialX - 0.16) / 0.68);
  const y = 26 + 260 * (sky.celestialY - 0.1);
  return (
    <G testID="sky-sun">
      <Circle cx={x} cy={y} r={62} fill="url(#today-sunlight)" />
      <Circle cx={x} cy={y} r={19} fill="#ffb84d" />
    </G>
  );
}

function Falling({ sky, pages }: { sky: SkyLook; pages: readonly number[] }) {
  const snow = sky.condition === "snow";
  const color = snow ? "#ffffff" : sky.inkOnDark ? "#d5e2f5" : "#4d6a86";
  const lean = 3 + sky.wind * 4;
  return (
    <Svg
      testID={snow ? "sky-snow" : "sky-rain"}
      width="100%"
      height={420}
      style={{ position: "absolute", top: 0 }}
    >
      {pages.flatMap((left) =>
        drops.map(({ x, y, size }) =>
          snow ? (
            <Circle
              key={`${left}-${x}`}
              cx={left + x}
              cy={y}
              r={size * 1.7}
              fill={color}
              opacity={sky.inkOnDark ? 0.5 : 0.9}
            />
          ) : (
            <Path
              key={`${left}-${x}`}
              d={`M${left + x} ${y}l${-lean} ${15 * size}`}
              stroke={color}
              strokeWidth={1.5}
              strokeLinecap="round"
              opacity={0.34}
            />
          ),
        ),
      )}
    </Svg>
  );
}

/**
 * The landscape behind Today's header: rituals' hills under the sky as it is outside. It stands
 * still, and the words over it say the weather, so it has no label.
 */
export function SkyScene({ sky, width, top }: { sky: SkyLook; width: number; top: number }) {
  // Pages run from the right, where the sun is and where the words are short.
  const pages = Array.from(
    { length: Math.max(1, Math.ceil(width / page)) },
    (_, index) => width - page * (index + 1),
  );
  const night = sky.phase === "night" || sky.phase === "twilight";
  const hillsHeight = hillsIn(top);
  const count = cloudCount(sky);
  const starry = sky.phase === "night" && !hidden(sky.condition);
  return (
    <>
      <Svg width="100%" height={top + skyHeight} style={{ position: "absolute", top: 0 }}>
        <Defs>
          <RadialGradient id="today-sunlight">
            <Stop offset="0" stopColor="#ffd38a" stopOpacity={0.9} />
            <Stop offset="1" stopColor="#ffd38a" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="today-moonlight">
            <Stop offset="0" stopColor="#cfd2ff" stopOpacity={0.4} />
            <Stop offset="1" stopColor="#cfd2ff" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        {starry && (
          <G testID="sky-stars">
            {pages.flatMap((left) =>
              stars.map(([x, y, r, opacity]) => (
                <Circle
                  key={`${left}-${x}`}
                  cx={left + x}
                  cy={y + top / 2}
                  r={r}
                  fill="#ffffff"
                  opacity={opacity}
                />
              )),
            )}
          </G>
        )}
        <G transform={`translate(0 ${top})`}>
          {!hidden(sky.condition) && <SunOrMoon sky={sky} width={width} />}
          {/* A few clouds keep to the sun's end. Only a covered sky has them all the way across. */}
          {(count < clouds.length ? pages.slice(0, 1) : pages).flatMap((left) =>
            clouds
              .slice(0, count)
              .map(([x, y, scale]) => (
                <Path
                  key={`${left}-${x}`}
                  testID="sky-cloud"
                  d={cloud}
                  transform={`translate(${left + x} ${y}) scale(${scale})`}
                  fill={sky.hazeColor}
                  opacity={night ? 0.16 : 0.62}
                />
              )),
          )}
          {sky.condition === "storm" && (
            <Path
              testID="sky-lightning"
              d="M0 0l-13 25h11l-7 23 21-31h-11l8-17Z"
              transform={`translate(${width - 62} 58)`}
              fill="#ffd66b"
            />
          )}
        </G>
      </Svg>
      <Svg
        width="100%"
        height={hillsHeight}
        viewBox={`0 -10 ${page} 180`}
        preserveAspectRatio="none"
        style={{ position: "absolute", bottom: 0 }}
      >
        <Path d="M0 38C60 2 112 32 168 18S286-14 390 14V170H0Z" fill={sky.hillColors[0]} />
        <Path d="M0 76C70 46 128 58 196 70S320 24 390 50V170H0Z" fill={sky.hillColors[1]} />
        <Path d="M0 112C54 80 150 96 214 80S330 74 390 96V170H0Z" fill={sky.hillColors[2]} />
      </Svg>
      {sky.condition === "fog" && (
        <View
          testID="sky-fog"
          style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: hillsHeight + 30 }}
        >
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 1 1">
            <Defs>
              <LinearGradient id="today-fog" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={sky.hazeColor} stopOpacity={0} />
                <Stop offset="0.45" stopColor={sky.hazeColor} stopOpacity={night ? 0.4 : 0.85} />
                <Stop offset="1" stopColor={sky.hazeColor} stopOpacity={night ? 0.12 : 0.4} />
              </LinearGradient>
            </Defs>
            <Rect width="1" height="1" fill="url(#today-fog)" />
          </Svg>
        </View>
      )}
      {(wet(sky.condition) || sky.condition === "snow") && <Falling sky={sky} pages={pages} />}
    </>
  );
}
