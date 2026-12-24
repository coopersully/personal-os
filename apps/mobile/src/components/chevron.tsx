import { View } from "react-native";
import { useTheme } from "../theme";
import { Icon } from "./icons";

const turns = { right: "0deg", down: "90deg", left: "180deg", up: "270deg" } as const;
/** `text` sits beside a line of 13–17pt words, `row` ends a row, `button` stands alone. */
const sizes = { text: 14, row: 16, button: 20 } as const;

/**
 * The one arrowhead. `right` opens another page, `down` opens something in place, `up` closes it and
 * `left` goes back. Its box is as large as the drawn glyph, so a gap beside it is the gap a person
 * sees and centring it centres the drawing. Put it in a row with `alignItems: "center"`.
 */
export function Chevron({
  direction = "right",
  size = "row",
  color,
  testID,
}: {
  direction?: keyof typeof turns;
  size?: keyof typeof sizes;
  color?: string | undefined;
  testID?: string;
}) {
  const t = useTheme();
  const square = sizes[size];
  // The registry glyph fills 11 by 20 of its 24-point square, a little right of the middle.
  const across = (square * 11) / 24;
  const along = (square * 20) / 24;
  const upright = direction === "right" || direction === "left";
  const width = upright ? across : along;
  const height = upright ? along : across;
  return (
    <View testID={testID} pointerEvents="none" style={{ width, height, flexShrink: 0 }}>
      <View
        style={{
          position: "absolute",
          left: (width - square) / 2,
          top: (height - square) / 2,
          width: square,
          height: square,
          transform: [{ rotate: turns[direction] }, { translateX: -square / 48 }],
        }}
      >
        <Icon name="chevron" size={square} color={color ?? t.secondary} />
      </View>
    </View>
  );
}
