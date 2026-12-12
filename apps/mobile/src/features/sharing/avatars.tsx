import type { Person } from "@personal-os/domain";
import { Text, View } from "react-native";
import { useTheme, workspaceColor } from "../../theme";
import { initials } from "./format";

/** A person's initials on a quiet Tasks tint. nohmi stores no profile photos yet. */
export function Avatar({ person, size = 28 }: { person: Person; size?: number }) {
  const t = useTheme();
  const color = workspaceColor(t, "tasks");
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: `${color}22`,
        borderWidth: 1.5,
        borderColor: t.surface,
      }}
    >
      <Text
        style={{ color, fontSize: Math.round(size * 0.4), fontWeight: "600" }}
        maxFontSizeMultiplier={1.2}
      >
        {initials(person.displayName)}
      </Text>
    </View>
  );
}

/** Overlapping avatars with a "+N" chip past `max`. The names are the accessible label. */
export function AvatarStack({
  people,
  max = 4,
  size = 28,
}: {
  people: readonly Person[];
  max?: number;
  size?: number;
}) {
  const t = useTheme();
  const shown = people.slice(0, max);
  const hidden = people.length - shown.length;
  return (
    <View
      accessible
      accessibilityLabel={people.map((person) => person.displayName).join(", ")}
      style={{ flexDirection: "row", alignItems: "center" }}
    >
      {shown.map((person, index) => (
        <View key={person.userId} style={{ marginLeft: index === 0 ? 0 : -size / 3 }}>
          <Avatar person={person} size={size} />
        </View>
      ))}
      {hidden > 0 && (
        <Text style={{ color: t.secondary, fontSize: 13, marginLeft: 6 }}>+{hidden}</Text>
      )}
    </View>
  );
}
