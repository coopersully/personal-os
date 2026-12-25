import { Text, type TextProps, useWindowDimensions } from "react-native";
import { useTheme } from "../theme";

/** Beyond twice the size, a label and its value no longer fit side by side in whole words. */
const maxScale = 2;
/** Room for the longest word, so the other column gives way before this one breaks a word. */
export function longestWord(children: unknown, scale: number) {
  if (typeof children !== "string" || scale <= 1) return 0;
  const letters = Math.max(...children.split(/\s+/).map((word) => word.length));
  return Math.min(170, Math.ceil(letters * 17 * 0.58 * Math.min(scale, maxScale)));
}
/** Both columns can shrink and wrap; the icon/accessory keep their own fixed space. */
export function SettingLabel({ style, ...props }: TextProps) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  return (
    <Text
      maxFontSizeMultiplier={maxScale}
      {...props}
      style={[
        {
          flex: 1,
          flexShrink: 1,
          minWidth: longestWord(props.children, fontScale),
          color: t.ink,
          fontSize: 17,
        },
        style,
      ]}
    />
  );
}
export function SettingValue({ style, ...props }: TextProps) {
  const t = useTheme();
  return (
    <Text
      maxFontSizeMultiplier={maxScale}
      {...props}
      style={[
        {
          maxWidth: "65%",
          minWidth: 0,
          flexShrink: 1,
          textAlign: "right",
          color: t.secondary,
          fontSize: 17,
        },
        style,
      ]}
    />
  );
}
/** Secondary line under a row's label: an address, a status, a short description. */
export function SettingDetail({ style, ...props }: TextProps) {
  const t = useTheme();
  return <Text {...props} style={[{ minWidth: 0, color: t.secondary, fontSize: 15 }, style]} />;
}
