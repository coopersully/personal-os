import type { CloudProvider, ConnectedApp } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { radius, useTheme } from "../../theme";
import { accessAreas, useAreaColor } from "./access-row";
import { type AppBrand, brandOf, isUnused, levelOf, type WiredArea } from "./connected-apps";
import { ProviderMark } from "./provider-mark";

/** An app's mark on a tile. Without artwork nohmi may show, it is the first letter of its name. */
export function AppTile({
  app,
  size = 40,
}: {
  app: Pick<ConnectedApp, "name" | "returnsTo" | "kind">;
  size?: number;
}) {
  return app.kind === "key" ? (
    <MarkTile size={size} />
  ) : (
    <MarkTile brand={brandOf(app.name, app.returnsTo)} name={app.name} size={size} />
  );
}

/** A brand, a letter, or a key when it is given neither. */
export function MarkTile({
  brand,
  name,
  size = 40,
}: {
  brand?: AppBrand | CloudProvider | undefined;
  name?: string;
  size?: number;
}) {
  const t = useTheme();
  return (
    <View
      accessible={false}
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.31,
        borderCurve: "continuous",
        borderWidth: 1.5,
        borderColor: t.line,
        backgroundColor: t.canvas,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {brand ? (
        <ProviderMark brand={brand} size={Math.round(size * 0.56)} decorative />
      ) : name ? (
        <Text
          allowFontScaling={false}
          style={{ color: t.ink, fontSize: size * 0.42, fontWeight: "600" }}
        >
          {name.trim().slice(0, 1).toUpperCase() || "?"}
        </Text>
      ) : (
        <Icon name="key" size={Math.round(size * 0.5)} color={t.ink} />
      )}
    </View>
  );
}

const barWords = { change: "can change", read: "can read", off: "can’t see" } as const;
/** An app as a card: its mark, what it is doing, and one bar for each workspace. */
export function AppCard({
  app,
  line,
  areas,
  now,
  onPress,
}: {
  app: ConnectedApp;
  line: string;
  areas: readonly WiredArea[];
  now: Date;
  onPress: () => void;
}) {
  const t = useTheme();
  const colorOf = useAreaColor();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={app.name}
      accessibilityValue={{
        text: [
          line,
          ...areas.map((area) => `${barWords[levelOf(app, area)]} ${accessAreas[area].label}`),
        ].join(", "),
      }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: "46%",
        minWidth: 0,
        gap: 10,
        padding: 14,
        borderRadius: 20,
        borderCurve: "continuous",
        backgroundColor: t.surface,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ opacity: isUnused(app, now) || !app.live ? 0.55 : 1 }}>
        <AppTile app={app} />
      </View>
      <View>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.6}
          style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}
        >
          {app.name}
        </Text>
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.6}
          style={{ color: t.secondary, fontSize: 13 }}
        >
          {line}
        </Text>
      </View>
      <View style={{ flexDirection: "row", gap: 5 }}>
        {areas.map((area) => {
          const level = levelOf(app, area);
          const color = level === "off" ? t.line : colorOf(area);
          return (
            <View key={area} style={{ flex: 1, flexDirection: "row", gap: 3 }}>
              {/* Reading is a dotted line everywhere on this page, so it never rests on color. */}
              {(level === "read" ? [0, 1, 2, 3] : [0]).map((part) => (
                <View
                  key={part}
                  style={{ flex: 1, height: 7, borderRadius: radius.pill, backgroundColor: color }}
                />
              ))}
            </View>
          );
        })}
      </View>
    </Pressable>
  );
}

/** The last card: another app. */
export function ConnectCard({
  title,
  detail,
  onPress,
}: {
  title: string;
  detail: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: "46%",
        minWidth: 0,
        gap: 10,
        padding: 14,
        borderRadius: 20,
        borderCurve: "continuous",
        borderWidth: 1.5,
        borderColor: t.line,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.surface,
        }}
      >
        <Icon name="add" size={20} color={t.ink} />
      </View>
      <View>
        <Text maxFontSizeMultiplier={1.6} style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
          {title}
        </Text>
        <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 13 }}>
          {detail}
        </Text>
      </View>
    </Pressable>
  );
}
