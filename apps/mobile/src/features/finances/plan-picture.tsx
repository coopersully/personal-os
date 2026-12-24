import { G, Path, Text as SvgText } from "react-native-svg";
import { type PlanBand, streamBands, wholeMoney } from "./money-pictures";

export const planArtHeight = 262;
const fills: Record<PlanBand["key"], string> = {
  bills: "#8fd3ab",
  everyday: "#c9f5d9",
  debt: "#f0b79c",
  goals: "#ffd98a",
  extra: "#ffffff",
};

/** The plan's money arrives as one stream and parts into a band for each thing it is for. */
export function PaycheckStream({
  bands,
  height = planArtHeight,
}: {
  bands: readonly PlanBand[];
  height?: number;
}) {
  return (
    <G>
      {streamBands(bands, height).map(({ key, label, amount, from, to, height: thick, text }) => (
        <G key={key}>
          <Path
            d={`M0 ${from} C150 ${from} 160 ${to} 250 ${to} H390 V${to + thick} H250 C160 ${to + thick} 150 ${from + thick} 0 ${from + thick}Z`}
            fill={fills[key]}
          />
          <SvgText
            x={242}
            y={text.y}
            fontSize={text.size}
            fontWeight="600"
            fill={text.inside ? "#0c3626" : "#ffffff"}
          >
            {label}
          </SvgText>
          <SvgText
            x={376}
            y={text.y}
            textAnchor="end"
            fontSize={text.size}
            fontWeight="600"
            fill={text.inside ? "#0c3626" : "#ffffff"}
          >
            {wholeMoney(amount)}
          </SvgText>
        </G>
      ))}
    </G>
  );
}
