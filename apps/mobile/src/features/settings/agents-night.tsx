import type { AgentOverviewAgent, WorkspaceAgentKey } from "@personal-os/domain";
import { Circle, G, Line, Text as SvgText } from "react-native-svg";
import type { PicturePalette } from "../../components/picture-palette";

/** The sky while everyone else is asleep. The same in light and dark appearance. */
export const nightPalette: PicturePalette = {
  top: "#15161c",
  bottom: "#2d3040",
  ink: "#ffffff",
  dark: true,
};
/** Each workspace, bright enough for the night. */
export const glow = {
  mail: "#ff7fab",
  tasks: "#b48aff",
  calendar: "#7db4ff",
  finances: "#71d5a0",
  coordinator: "#ffffff",
};

/** A day from midnight to midnight, with a dot wherever a run falls. */
export function RunDay({
  agents,
  trigger,
  waiting,
}: {
  agents: readonly WorkspaceAgentKey[];
  trigger: AgentOverviewAgent["trigger"];
  waiting: boolean;
}) {
  if (trigger?.type !== "scheduled") return null;
  const color = agents.length === 1 && agents[0] ? glow[agents[0]] : glow.coordinator;
  const at = (hour: number) => 24 + (hour / 24) * 342;
  return (
    <G>
      <Line
        x1={24}
        y1={18}
        x2={366}
        y2={18}
        stroke="#ffffff"
        strokeOpacity={0.18}
        strokeWidth={2}
      />
      {trigger.localTimes.map((time) => {
        const [hour = 0, minute = 0] = time.split(":").map(Number);
        return (
          <Circle
            key={time}
            cx={at(hour + minute / 60)}
            cy={18}
            r={trigger.localTimes.length > 8 ? 4.5 : 8}
            fill={waiting ? nightPalette.top : color}
            stroke={color}
            strokeWidth={2}
          />
        );
      })}
      {(
        [
          [6, "6 AM"],
          [12, "Noon"],
          [18, "6 PM"],
        ] as const
      ).map(([hour, label]) => (
        <SvgText key={hour} x={at(hour)} y={46} fill="#ffffff" fontSize={12} textAnchor="middle">
          {label}
        </SvgText>
      ))}
    </G>
  );
}
