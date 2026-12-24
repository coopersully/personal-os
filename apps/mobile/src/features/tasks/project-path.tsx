import type { TaskProject } from "@personal-os/domain";
import { Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { radius, spacing, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { containerLook } from "../appearance/record-icon";
import { listTint } from "./list-presentation";
import { useProjectProgress } from "./navigation-counts";

const point = (share: number) => ({
  x: 12 + share * 296,
  y: 40 - 20 * Math.sin((share * Math.PI) / 2),
});
const line = (share: number) =>
  Array.from({ length: 25 }, (_, index) => point((share * index) / 24))
    .map(({ x, y }, index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");

/** How far a project is, as a path to its flag. The words beside it say the same. */
export function ProjectPath({
  done,
  total,
  color,
  testID,
}: {
  done: number;
  total: number;
  color: string;
  testID?: string;
}) {
  const t = useTheme();
  const share = Math.min(1, Math.max(0, done / total));
  const walked = share * step(useDrawing(), 0, 0.8);
  const at = point(walked);
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: "100%", aspectRatio: 324 / 52 }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 324 52">
        <Path
          d={line(1)}
          fill="none"
          stroke={color}
          strokeOpacity={0.3}
          strokeWidth={5}
          strokeLinecap="round"
        />
        {walked > 0 && (
          <Path
            d={line(walked)}
            fill="none"
            stroke={color}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        <Path
          d="M308 20V2h11l-3.500 4.500 3.500 4.500h-11"
          fill={share < 1 ? "none" : color}
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* At the end the flag is filled instead, so nothing covers it. */}
        {share < 1 && (
          <Circle cx={at.x} cy={at.y} r={9} fill={color} stroke={t.canvas} strokeWidth={3} />
        )}
      </Svg>
    </View>
  );
}

/** An opened project's own line: the path and how much of it is behind you. */
export function ProjectProgressLine({ project }: { project: TaskProject }) {
  const t = useTheme();
  const progress = useProjectProgress(project);
  const look = containerLook("project", project, useLooks()("task_project", project.id));
  const color = listTint(look.color, t.dark, workspaceColor(t, "tasks"));
  if (!progress?.total) return null;
  return (
    <View
      style={{
        padding: spacing.lg,
        gap: spacing.sm,
        marginBottom: spacing.md,
        borderRadius: radius.panel,
        borderCurve: "continuous",
        backgroundColor: withAlpha(color, t.dark ? 0.2 : 0.13),
      }}
    >
      <ProjectPath {...progress} color={color} />
      <Text style={{ color: t.ink, fontSize: 15 }}>
        {`${progress.done} of ${progress.total} done`}
      </Text>
    </View>
  );
}
