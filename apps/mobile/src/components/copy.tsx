import type { PropsWithChildren } from "react";
import { Text } from "react-native";
import { textStyle, useTheme } from "../theme";

/** Running copy on a workspace page: one size everywhere, secondary for supporting text. */
export function Copy({ children, secondary = false }: PropsWithChildren<{ secondary?: boolean }>) {
  const t = useTheme();
  return (
    <Text
      style={{ ...textStyle.subheadline, lineHeight: 21, color: secondary ? t.secondary : t.ink }}
    >
      {children}
    </Text>
  );
}

/** A section heading inside a workspace page or sheet. */
export function SectionTitle({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <Text accessibilityRole="header" style={{ ...textStyle.title3, color: t.ink }}>
      {children}
    </Text>
  );
}

/** The title at the top of a workspace page. */
export function PageTitle({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <Text accessibilityRole="header" style={{ ...textStyle.title, color: t.ink }}>
      {children}
    </Text>
  );
}
