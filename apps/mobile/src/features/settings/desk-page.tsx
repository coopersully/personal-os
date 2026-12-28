import { type ComponentProps, type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import Svg from "react-native-svg";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { useTheme } from "../../theme";
import { SkyButton } from "./agents-overview";

const side = 28;

type Drawing = { height: number; label: string | undefined; children: ReactNode };

/** A settings page beside the sidebar: a drawing across the window, then the page on a sheet. */
export function DeskPage({
  palette,
  title,
  detail,
  actions,
  drawing,
  children,
  ...refresh
}: {
  palette: { top: string; bottom: string; ink: string };
  title: string;
  detail: string | undefined;
  /** Most secondary first. The last one is the page's main action. */
  actions: readonly RowAction[];
  /** The picture for the width it has, once that is known. */
  drawing: ((width: number) => Drawing) | null;
  children: (width: number) => ReactNode;
} & Pick<ComponentProps<typeof Screen>, "onRefresh" | "refreshScope">) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const wide = width >= 700;
  const inner = Math.max(0, width - side * 2);
  const drawn = inner > 0 ? drawing?.(inner) : null;
  return (
    <Screen edgeToEdge {...refresh}>
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <View
          style={{
            paddingTop: 26,
            paddingBottom: 40,
            paddingHorizontal: side,
            backgroundColor: palette.top,
            experimental_backgroundImage: `linear-gradient(${palette.top}, ${palette.bottom})`,
          }}
        >
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}
          >
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300 }}>
              <Text
                accessibilityRole="header"
                style={{
                  color: palette.ink,
                  fontSize: wide ? 40 : 33,
                  lineHeight: wide ? 44 : 36,
                  fontWeight: "700",
                  letterSpacing: -1,
                }}
              >
                {title}
              </Text>
              {detail && (
                <Text style={{ color: palette.ink, fontSize: 17, lineHeight: 24, marginTop: 6 }}>
                  {detail}
                </Text>
              )}
            </View>
            {actions.length > 0 && (
              <View style={{ flexDirection: "row", gap: 10 }}>
                {actions.map(({ id, label, onPress }, index) => (
                  <SkyButton
                    key={id}
                    solid={index === actions.length - 1}
                    label={label}
                    onPress={onPress}
                  />
                ))}
              </View>
            )}
          </View>
          {drawn && (
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={drawn.label}
              style={{ marginTop: 18 }}
            >
              <Svg width={inner} height={drawn.height} viewBox={`0 0 ${inner} ${drawn.height}`}>
                {drawn.children}
              </Svg>
            </View>
          )}
        </View>
        <View
          style={{
            marginTop: -26,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            backgroundColor: t.canvas,
            paddingHorizontal: wide ? side : 18,
            paddingVertical: 20,
            gap: 24,
          }}
        >
          {children(inner)}
        </View>
      </View>
    </Screen>
  );
}

/** One column for each child, as many side by side as fit, up to four. */
export function DeskColumns({
  width,
  children,
}: {
  width: number;
  children: readonly ReactNode[];
}) {
  const across = Math.max(1, Math.min(children.length, 4, Math.floor((width + side) / 300)));
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: side }}>
      {children.map((child, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: the child inside has its own key.
          key={index}
          style={{
            width: across > 1 ? (width - side * (across - 1)) / across - 0.5 : "100%",
            gap: 12,
          }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}
