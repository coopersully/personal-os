import { Gauge, HStack, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  background,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity } from "expo-widgets";

export type RitualActivityProps = {
  title: string;
  remaining: number;
  total: number;
  sky: { topColor: string; bottomColor: string; ink: string; secondary: string };
  steps: { id: string; label: string }[];
};
export default createLiveActivity("PersonalOsRitual", (props: RitualActivityProps) => {
  "widget";
  const sky = props.sky ?? {
    topColor: "#24365b",
    bottomColor: "#536890",
    ink: "#ffffff",
    secondary: "#e0e6fa",
  };
  const total = props.total ?? props.remaining;
  const completed = total - props.remaining;
  return {
    banner: (
      <HStack
        spacing={14}
        modifiers={[
          padding({ all: 16 }),
          background({
            type: "linearGradient",
            colors: [sky.topColor, sky.bottomColor],
            startPoint: { x: 0, y: 0 },
            endPoint: { x: 1, y: 1 },
          }),
        ]}
      >
        <VStack alignment="leading" spacing={6}>
          <Text
            modifiers={[
              font({ size: 17, weight: "semibold" }),
              foregroundStyle(sky.ink),
              lineLimit(1),
            ]}
          >
            {props.title}
          </Text>
          {props.steps.map((step) => (
            <Text
              key={step.id}
              modifiers={[font({ size: 14 }), foregroundStyle(sky.ink), lineLimit(2)]}
            >
              {step.label}
            </Text>
          ))}
          <Text modifiers={[font({ size: 12 }), foregroundStyle(sky.secondary)]}>
            {props.remaining} left
          </Text>
        </VStack>
        <Spacer />
        <Gauge
          value={completed}
          max={Math.max(total, 1)}
          modifiers={[
            gaugeStyle("circularCapacity"),
            tint(sky.ink),
            frame({ width: 48, height: 48 }),
          ]}
          currentValueLabel={
            <Text modifiers={[font({ size: 11, weight: "semibold" }), foregroundStyle(sky.ink)]}>
              {completed}/{total}
            </Text>
          }
        >
          <Text>Steps completed</Text>
        </Gauge>
      </HStack>
    ),
    compactLeading: <Text>nohmi</Text>,
    compactTrailing: <Text>{props.remaining}</Text>,
    minimal: <Text>{props.remaining}</Text>,
    expandedCenter: <Text>{props.title}</Text>,
    expandedBottom: <Text>{props.steps[0]?.label ?? ""}</Text>,
  };
});
