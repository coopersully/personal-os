import { Circle, G, Path, Text } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { popStep, step } from "../../components/drawing-steps";
import { pictureOverlap } from "../../components/picture";
import { type SkyCluster, skyArtHeight } from "./sky-layout";

const night = "#1a1440";

/** What nohmi knows as a night sky. `squeeze` flattens it for a short phone. */
export function MemorySkyArt({
  clusters,
  squeeze = 1,
}: {
  clusters: readonly SkyCluster[];
  squeeze?: number;
}) {
  // The sky is empty while it loads, and that isn't the sky the person waits for.
  const progress = useDrawing(clusters.length ? "memory" : "empty memory");
  // The stars of one cluster after another come out, then the lines between them and their names.
  const shown = (index: number) => (0.4 * index) / Math.max(1, clusters.length);
  // The sheet's rounded top covers the end of the drawing; the lowest names stay above it.
  const lowest = skyArtHeight(clusters) * squeeze - pictureOverlap - 10;
  return (
    <>
      {clusters.map(({ id, color, dots, links }, index) => (
        <G key={id}>
          {links.map(([from, to]) => (
            <Path
              key={from.id}
              d={`M${from.x} ${from.y * squeeze}L${to.x} ${to.y * squeeze}`}
              stroke={color}
              strokeOpacity={0.35 * step(progress, shown(index) + 0.2, shown(index) + 0.6)}
              strokeWidth={1.2}
            />
          ))}
          {dots.map((dot) => (
            <Circle
              key={dot.id}
              cx={dot.x}
              cy={dot.y * squeeze}
              r={dot.r * popStep(progress, shown(index), shown(index) + 0.4)}
              fill={color}
            />
          ))}
        </G>
      ))}
      {/* Names go over every cluster, outlined in the sky so a dot behind never cuts a letter. */}
      {clusters.map(({ id, label, count, center, labelY }, index) => (
        <G key={id} opacity={step(progress, shown(index) + 0.3, shown(index) + 0.6)}>
          {[night, undefined].map((outline) => (
            <Text
              key={outline ?? "name"}
              x={center.x}
              y={Math.min(labelY * squeeze, lowest)}
              textAnchor="middle"
              fontSize={13}
              fontWeight="600"
              fill="#ffffff"
              {...(outline && {
                stroke: outline,
                strokeWidth: 4,
                // Sharp joins would grow spikes out of the letters.
                strokeLinejoin: "round" as const,
                strokeLinecap: "round" as const,
              })}
            >
              {`${label} ${count}`}
            </Text>
          ))}
        </G>
      ))}
    </>
  );
}
